/**
 * Rule data for the tree-sitter engine: request-input sources, sanitizers and
 * sinks per CWE × language family. Localization candidates only — a hit means
 * "a human should look here", never proof of exploitability.
 */

import type { LangId } from "./grammar";

export type Family = "js" | "py" | "java" | "go";

export function familyOf(lang: LangId): Family {
  switch (lang) {
    case "javascript":
    case "typescript":
    case "tsx":
      return "js";
    case "python":
      return "py";
    case "java":
      return "java";
    case "go":
      return "go";
  }
}

/**
 * Request-input sources. Tested (anchored) against the text of member / attribute /
 * selector nodes and against call callees.
 */
export const SOURCES: Record<Family, RegExp> = {
  js: /^(?:req|request|ctx|ctx\.request)\.(?:query|params|body|headers|cookies|files|file|hostname|path|url|originalUrl)\b|^(?:req|request)\.(?:get|header|param)$|^(?:window\.|document\.)?location\.(?:search|hash|href)\b|^document\.(?:URL|documentURI|referrer|cookie)\b|^(?:c|ctx|context)\.req\.(?:query|queries|param|header|json|text|formData|parseBody|valid|url|path)\b|^(?:req|request)\.(?:json|formData|text|nextUrl)\b|^(?:getQuery|readBody|getRouterParams?)$/,
  py: /^self\.get_(?:query_|body_)?arguments?$|^(?:self\.)?request\.(?:args|form|values|json|data|files|cookies|headers|GET|POST|body|query_params|path_params|FILES|COOKIES|META|get_json|get_data)\b/,
  java: /\.(?:getParameter|getParameterValues|getParameterMap|getParameterNames|getHeader|getHeaders|getHeaderNames|getQueryString|getCookies|getInputStream|getReader|getPathInfo|getServletPath|getOriginalFilename|getRequestURI|getRequestURL|getPart)$/,
  go: /^(?:r|req|request)\.(?:URL|Form|PostForm|MultipartForm|Header|Body|FormValue|PostFormValue|Cookie|Cookies|RequestURI|PathValue)\b|^mux\.Vars$|^chi\.URLParam$|^(?:c|ctx)\.(?:Query|Param|PostForm|DefaultQuery|DefaultPostForm|GetHeader|FormValue|QueryParam|QueryParams|Params|Queries)$/,
};

/** Java handler parameters bound from the request (Spring / JAX-RS annotations). */
export const JAVA_TAINTED_PARAM_ANNOTATIONS =
  /@(?:RequestParam|PathVariable|RequestBody|RequestHeader|CookieValue|ModelAttribute|QueryParam|PathParam|FormParam|HeaderParam)\b/;

/**
 * Calls whose result is safe for some CWEs: numeric parsing is safe everywhere,
 * HTML escaping only protects HTML output, basename only protects paths, …
 */
export interface Sanitizer {
  re: RegExp;
  cwes: "all" | string[];
}

const XSS = ["CWE-79"];
const PATH = ["CWE-22"];
const SQL = ["CWE-89"];
const CMD = ["CWE-78"];

export const SANITIZERS: Record<Family, Sanitizer[]> = {
  js: [
    { re: /(?:^|\.)(?:parseInt|parseFloat|Number|Boolean|isValidObjectId|isInteger|isUUID)$/, cwes: "all" },
    { re: /(?:^|\.)encodeURIComponent$/, cwes: [...XSS, "url-part"] },
    { re: /(?:^|\.)(?:escapeHtml|escapeHTML|htmlEscape|sanitizeHtml|encodeURI)$|^(?:xss|he\.(?:encode|escape)|validator\.escape|DOMPurify\.sanitize|_\.escape|lodash\.escape)$/, cwes: XSS },
    { re: /(?:^|\.)basename$/, cwes: PATH },
    { re: /^(?:mysql|SqlString|sqlstring|connection|pool|db|conn)\.(?:escape|escapeId|format)$|(?:^|\.)escapeLiteral$/, cwes: SQL },
    { re: /^(?:shellescape|shellEscape|shellQuote\.quote|quote)$/, cwes: CMD },
  ],
  py: [
    { re: /^(?:int|float|bool|uuid\.UUID|UUID|decimal\.Decimal|Decimal)$/, cwes: "all" },
    { re: /^(?:html\.escape|escape|markupsafe\.escape|flask\.escape|bleach\.clean|escape_html|html_escape|escape_for_html|cgi\.escape|django\.utils\.html\.escape|conditional_escape)$/, cwes: XSS },
    { re: /^(?:secure_filename|werkzeug\.utils\.secure_filename|os\.path\.basename|basename)$/, cwes: PATH },
    { re: /^(?:urllib\.parse\.quote|urllib\.parse\.quote_plus|quote_plus|urllib\.quote)$/, cwes: ["url-part"] },
    { re: /^(?:shlex\.quote|pipes\.quote|quote)$/, cwes: CMD },
  ],
  java: [
    { re: /(?:^|\.)(?:parseInt|parseLong|parseDouble|parseFloat|parseBoolean)$|^(?:Integer|Long|Double|Boolean|UUID)\.(?:valueOf|fromString)$/, cwes: "all" },
    { re: /(?:^|\.)(?:escapeHtml4|escapeHtml|escapeXml11|forHtml|forHtmlContent|forHtmlAttribute|forJavaScript|encodeForHTML|encodeForHTMLAttribute|encodeForJavaScript|htmlEscape)$/, cwes: XSS },
    { re: /^(?:URLEncoder\.encode|UriUtils\.encode\w*)$/, cwes: ["url-part"] },
    { re: /(?:^|\.)encodeForSQL$/, cwes: SQL },
    { re: /(?:^|\.)encodeForOS$/, cwes: CMD },
    { re: /^FilenameUtils\.getName$|\.getFileName$/, cwes: PATH },
  ],
  go: [
    { re: /^strconv\.(?:Atoi|ParseInt|ParseUint|ParseFloat|ParseBool|Itoa|FormatInt|FormatUint|FormatFloat|FormatBool)$|^uuid\.Parse$/, cwes: "all" },
    { re: /^(?:html\.EscapeString|template\.HTMLEscapeString|template\.JSEscapeString)$/, cwes: XSS },
    { re: /^url\.(?:QueryEscape|PathEscape)$/, cwes: [...XSS, "url-part"] },
    { re: /^(?:filepath\.Base|path\.Base)$/, cwes: PATH },
  ],
};

/** Calls that format a string from their receiver / arguments. */
export const FORMATTERS: Record<Family, RegExp> = {
  js: /^(?:util\.format|format|sprintf|vsprintf)$|\.(?:concat|replace|join)$/,
  py: /\.format$|^(?:str\.format|format)$|\.join$/,
  java: /^(?:String\.format|MessageFormat\.format|String\.join)$|\.(?:concat|formatted)$/,
  go: /^fmt\.Sprintf$|^fmt\.Sprint$|^strings\.Join$/,
};

export type SinkWhen =
  /** Request input reaches the sink (strongest). */
  | "tainted"
  /** Request input, or a dynamically built value (literal parts must match `literalRe`). */
  | "tainted-or-dynamic"
  /** Any use of the API is worth a look; request input raises the score. */
  | "always";

export interface SinkSpec {
  id: string;
  cwe: string;
  families: Family[];
  kind: "call" | "new" | "assign" | "jsx-attr" | "return";
  /** Callee text (call / new) or assignment target text (assign). */
  target?: RegExp;
  /** Receivers to exclude (e.g. `regex.exec`). */
  notTarget?: RegExp;
  /** Argument indexes to check; default: all. "query" = first argument that is not a Go context. */
  args?: number[] | "query";
  /** Python: the name of that argument when it is passed by keyword. */
  keyword?: string;
  when: SinkWhen;
  /** Dynamic-only matches must have literal text matching this (e.g. SQL keywords). */
  literalRe?: RegExp;
  /** Keyword argument / option that must be present: `shell=True`, `{shell: true}`. */
  requireOption?: { name: string; value: RegExp };
  /** Keyword argument / option whose presence makes the call safe: `Loader=SafeLoader`. */
  safeOption?: { name: string; value: RegExp };
  /** Only flag when the whole file lacks this (e.g. XXE hardening calls). */
  fileLacks?: RegExp;
  /** Values whose fixed literal prefix matches this are safe (e.g. a pinned scheme + host). */
  safePrefix?: RegExp;
  title: string;
}

const SQL_TEXT =
  /\b(?:SELECT|INSERT|UPDATE|DELETE|WHERE|FROM|INTO|VALUES|ORDER\s+BY|GROUP\s+BY|JOIN|LIKE|UNION)\b|=\s*['"]?\s*$/i;
const HTML_TEXT = /<\s*\/?\s*[a-z!]/i;
const ANY = /.*/;

export const SINKS: SinkSpec[] = [
  // ─── CWE-89 SQL injection ────────────────────────────────────────────────
  {
    id: "sql-call",
    cwe: "CWE-89",
    families: ["js"],
    kind: "call",
    target: /(?:^|\.)(?:query|execute|raw|whereRaw|orderByRaw|havingRaw|joinRaw|\$queryRawUnsafe|\$executeRawUnsafe|queryRawUnsafe|executeRawUnsafe)$/,
    args: [0],
    when: "tainted-or-dynamic",
    literalRe: SQL_TEXT,
    title: "SQL query built from dynamic input",
  },
  {
    id: "sql-call",
    cwe: "CWE-89",
    families: ["py"],
    kind: "call",
    target: /(?:^|\.)(?:execute|executemany|executescript|raw|extra|mogrify|read_sql|read_sql_query|text)$/,
    args: [0],
    when: "tainted-or-dynamic",
    literalRe: SQL_TEXT,
    title: "SQL query built from dynamic input",
  },
  {
    id: "sql-call",
    cwe: "CWE-89",
    families: ["java"],
    kind: "call",
    target: /(?:^|\.)(?:executeQuery|executeUpdate|executeLargeUpdate|execute|addBatch|prepareStatement|prepareCall|createQuery|createNativeQuery|createSQLQuery|queryForObject|queryForList|queryForMap|queryForRowSet|query|update|batchUpdate)$/,
    args: [0],
    when: "tainted-or-dynamic",
    literalRe: SQL_TEXT,
    title: "SQL query built from dynamic input",
  },
  {
    id: "sql-call",
    cwe: "CWE-89",
    families: ["go"],
    kind: "call",
    target: /\.(?:Query|QueryRow|QueryContext|QueryRowContext|Exec|ExecContext|Prepare|PrepareContext|Raw|Where|Order|Having|Joins|MustExec|Queryx|QueryRowx|NamedExec)$/,
    args: "query",
    when: "tainted-or-dynamic",
    literalRe: SQL_TEXT,
    title: "SQL query built from dynamic input",
  },

  // ─── CWE-79 Cross-site scripting ─────────────────────────────────────────
  {
    id: "xss-dom-assign",
    cwe: "CWE-79",
    families: ["js"],
    kind: "assign",
    target: /\.(?:innerHTML|outerHTML)$/,
    when: "tainted-or-dynamic",
    literalRe: ANY,
    title: "HTML built from dynamic input assigned to innerHTML",
  },
  {
    id: "xss-dom-call",
    cwe: "CWE-79",
    families: ["js"],
    kind: "call",
    target: /^document\.(?:write|writeln)$|\.insertAdjacentHTML$|^\$\(.*\)\.(?:html|append|prepend|after|before)$|^jQuery\(.*\)\.html$/,
    when: "tainted-or-dynamic",
    literalRe: ANY,
    title: "HTML built from dynamic input written to the DOM",
  },
  {
    id: "xss-react",
    cwe: "CWE-79",
    families: ["js"],
    kind: "jsx-attr",
    target: /^dangerouslySetInnerHTML$/,
    when: "tainted-or-dynamic",
    literalRe: ANY,
    title: "dangerouslySetInnerHTML with a dynamic value",
  },
  {
    id: "xss-response",
    cwe: "CWE-79",
    families: ["js"],
    kind: "call",
    target: /^(?:res|response|reply|ctx)\.(?:send|write|end)$/,
    args: [0],
    when: "tainted",
    title: "Request input reflected into an HTTP response",
  },
  {
    id: "xss-template",
    cwe: "CWE-79",
    families: ["py"],
    kind: "call",
    target: /^(?:render_template_string|Markup|mark_safe|SafeString|markupsafe\.Markup|jinja2\.Template|Template)$/,
    args: [0],
    when: "tainted-or-dynamic",
    literalRe: ANY,
    title: "Unescaped HTML / template built from dynamic input",
  },
  {
    id: "xss-response",
    cwe: "CWE-79",
    families: ["py"],
    kind: "call",
    target: /^(?:make_response|HttpResponse|Response)$/,
    args: [0],
    when: "tainted",
    title: "Request input reflected into an HTTP response",
  },
  {
    id: "xss-return-html",
    cwe: "CWE-79",
    families: ["py"],
    kind: "return",
    when: "tainted",
    literalRe: HTML_TEXT,
    title: "Handler returns HTML containing request input",
  },
  {
    id: "xss-response",
    cwe: "CWE-79",
    families: ["java"],
    kind: "call",
    target: /(?:getWriter\(\)|getOutputStream\(\)|\bout|\bwriter|\bpw)\.(?:print|println|write|printf|format|append)$/,
    when: "tainted",
    title: "Request input written to the HTTP response",
  },
  {
    id: "xss-response",
    cwe: "CWE-79",
    families: ["go"],
    kind: "call",
    target: /^(?:fmt\.Fprintf|fmt\.Fprint|fmt\.Fprintln|io\.WriteString|w\.Write|w\.WriteString)$/,
    when: "tainted",
    title: "Request input written to the HTTP response",
  },
  {
    id: "xss-template-html",
    cwe: "CWE-79",
    families: ["go"],
    kind: "call",
    target: /^template\.(?:HTML|JS|HTMLAttr|URL)$/,
    when: "tainted-or-dynamic",
    literalRe: ANY,
    title: "Dynamic value marked as trusted HTML (template.HTML)",
  },

  // ─── CWE-22 Path traversal ───────────────────────────────────────────────
  {
    id: "path-fs",
    cwe: "CWE-22",
    families: ["js"],
    kind: "call",
    target: /(?:^|\.)(?:readFile|readFileSync|createReadStream|createWriteStream|writeFile|writeFileSync|appendFile|appendFileSync|unlink|unlinkSync|rm|rmSync|readdir|readdirSync|open|openSync|sendFile|download|copyFile|rename)$/,
    notTarget: /^(?:window|document)\./,
    args: [0],
    when: "tainted",
    title: "Request input used as a filesystem path",
  },
  {
    id: "path-fs",
    cwe: "CWE-22",
    families: ["py"],
    kind: "call",
    target: /^(?:open|io\.open|codecs\.open|send_file|FileResponse|os\.remove|os\.unlink|os\.rmdir|os\.listdir|shutil\.\w+|Path|pathlib\.Path|os\.open)$/,
    args: [0],
    when: "tainted",
    title: "Request input used as a filesystem path",
  },
  {
    id: "path-fs",
    cwe: "CWE-22",
    families: ["java"],
    kind: "new",
    target: /^(?:File|FileInputStream|FileOutputStream|FileReader|FileWriter|RandomAccessFile)$/,
    when: "tainted",
    title: "Request input used as a filesystem path",
  },
  {
    id: "path-fs",
    cwe: "CWE-22",
    families: ["java"],
    kind: "call",
    target: /^(?:Paths\.get|Path\.of|Files\.\w+)$/,
    when: "tainted",
    title: "Request input used as a filesystem path",
  },
  {
    id: "path-fs",
    cwe: "CWE-22",
    families: ["go"],
    kind: "call",
    target: /^(?:os\.(?:Open|OpenFile|ReadFile|WriteFile|Create|Remove|RemoveAll|ReadDir)|ioutil\.(?:ReadFile|WriteFile|ReadDir)|http\.ServeFile|c\.File|c\.Attachment)$/,
    when: "tainted",
    title: "Request input used as a filesystem path",
  },

  // ─── CWE-78 OS command injection ─────────────────────────────────────────
  {
    id: "cmd-shell",
    cwe: "CWE-78",
    families: ["js"],
    kind: "call",
    target: /^(?:exec|execSync|(?:child_process|childProcess|cp|proc|shell)\.(?:exec|execSync))$/,
    args: [0],
    when: "tainted-or-dynamic",
    literalRe: ANY,
    title: "Shell command built from dynamic input",
  },
  {
    id: "cmd-shell-option",
    cwe: "CWE-78",
    families: ["js"],
    kind: "call",
    target: /(?:^|\.)(?:spawn|spawnSync|execFile|execFileSync)$/,
    requireOption: { name: "shell", value: /^true$/ },
    when: "tainted-or-dynamic",
    literalRe: ANY,
    title: "Command run through a shell with dynamic input",
  },
  {
    id: "cmd-spawn",
    cwe: "CWE-78",
    families: ["js"],
    kind: "call",
    target: /(?:^|\.)(?:spawn|spawnSync|execFile|execFileSync)$/,
    args: [0],
    when: "tainted",
    title: "Request input chooses the executable",
  },
  {
    id: "cmd-shell",
    cwe: "CWE-78",
    families: ["py"],
    kind: "call",
    target: /^(?:os\.system|os\.popen|subprocess\.getoutput|subprocess\.getstatusoutput|commands\.getoutput)$/,
    args: [0],
    when: "tainted-or-dynamic",
    literalRe: ANY,
    title: "Shell command built from dynamic input",
  },
  {
    id: "cmd-shell-option",
    cwe: "CWE-78",
    families: ["py"],
    kind: "call",
    target: /^subprocess\.(?:call|run|Popen|check_output|check_call)$/,
    args: [0],
    requireOption: { name: "shell", value: /^True$/ },
    when: "tainted-or-dynamic",
    literalRe: ANY,
    title: "Command run with shell=True and dynamic input",
  },
  {
    id: "cmd-exec",
    cwe: "CWE-78",
    families: ["java"],
    kind: "call",
    target: /(?:^|\.)(?:Runtime\.exec|getRuntime\(\)\.exec)$|^(?:runtime|rt)\.exec$/,
    when: "tainted-or-dynamic",
    literalRe: ANY,
    title: "OS command built from dynamic input",
  },
  {
    id: "cmd-exec",
    cwe: "CWE-78",
    families: ["java"],
    kind: "new",
    target: /^ProcessBuilder$/,
    when: "tainted",
    title: "Request input passed to ProcessBuilder",
  },
  {
    id: "cmd-exec",
    cwe: "CWE-78",
    families: ["java"],
    kind: "call",
    target: /^ProcessBuilder\.command$/,
    when: "tainted",
    title: "Request input passed to ProcessBuilder",
  },
  {
    id: "cmd-exec",
    cwe: "CWE-78",
    families: ["go"],
    kind: "call",
    target: /^exec\.(?:Command|CommandContext)$/,
    when: "tainted",
    title: "Request input passed to exec.Command",
  },

  // ─── CWE-94 Code injection ───────────────────────────────────────────────
  {
    id: "code-eval",
    cwe: "CWE-94",
    families: ["js"],
    kind: "call",
    target: /^(?:eval|window\.eval|globalThis\.eval|vm\.runInNewContext|vm\.runInThisContext|vm\.runInContext|vm\.compileFunction)$/,
    args: [0],
    when: "tainted-or-dynamic",
    literalRe: ANY,
    title: "Dynamic code evaluated with eval / vm",
  },
  {
    id: "code-eval",
    cwe: "CWE-94",
    families: ["js"],
    kind: "new",
    target: /^(?:Function|vm\.Script|Script)$/,
    when: "tainted-or-dynamic",
    literalRe: ANY,
    title: "Code compiled from a dynamic string (new Function / vm.Script)",
  },
  {
    id: "code-timer-string",
    cwe: "CWE-94",
    families: ["js"],
    kind: "call",
    target: /^(?:setTimeout|setInterval|window\.setTimeout|window\.setInterval)$/,
    args: [0],
    when: "tainted",
    title: "Request input evaluated as a timer string",
  },
  {
    id: "code-eval",
    cwe: "CWE-94",
    families: ["py"],
    kind: "call",
    target: /^(?:eval|exec|compile|builtins\.eval|builtins\.exec)$/,
    args: [0],
    when: "tainted-or-dynamic",
    literalRe: ANY,
    title: "Dynamic code evaluated with eval / exec",
  },
  {
    id: "code-eval",
    cwe: "CWE-94",
    families: ["java"],
    kind: "call",
    target: /(?:engine|scriptEngine|ScriptEngine|getEngineByName\([^)]*\))\.eval$|\.parseExpression$/,
    args: [0],
    when: "tainted-or-dynamic",
    literalRe: ANY,
    title: "Dynamic script / expression evaluated",
  },

  // ─── CWE-502 Unsafe deserialization ──────────────────────────────────────
  {
    id: "deser",
    cwe: "CWE-502",
    families: ["py"],
    kind: "call",
    target: /^(?:pickle|cPickle|_pickle|dill|cloudpickle|shelve|marshal|jsonpickle|joblib)\.(?:loads|load|open|decode|Unpickler)$|^yaml\.(?:unsafe_load|unsafe_load_all|full_load)$|^(?:pd|pandas)\.read_pickle$/,
    args: [0],
    when: "always",
    title: "Unsafe deserialization API",
  },
  {
    id: "deser-yaml",
    cwe: "CWE-502",
    families: ["py"],
    kind: "call",
    target: /^yaml\.(?:load|load_all)$/,
    args: [0],
    safeOption: { name: "Loader", value: /Safe|BaseLoader/ },
    when: "always",
    title: "yaml.load without a safe Loader",
  },
  // ML model files are pickles: loading one runs whatever code it carries.
  {
    id: "deser-torch-load",
    cwe: "CWE-502",
    families: ["py"],
    kind: "call",
    target: /^torch\.load$/,
    args: [0],
    safeOption: { name: "weights_only", value: /^True$/ },
    when: "always",
    title: "torch.load without weights_only=True (pickle; unsafe before PyTorch 2.6 defaults)",
  },
  {
    id: "deser-numpy-pickle",
    cwe: "CWE-502",
    families: ["py"],
    kind: "call",
    target: /^(?:numpy|np)\.load$/,
    args: [0],
    requireOption: { name: "allow_pickle", value: /^True$/ },
    when: "always",
    title: "numpy.load with allow_pickle=True",
  },
  {
    id: "deser-keras-unsafe",
    cwe: "CWE-502",
    families: ["py"],
    kind: "call",
    target: /(?:^|\.)load_model$/,
    args: [0],
    requireOption: { name: "safe_mode", value: /^False$/ },
    when: "always",
    title: "Keras load_model with safe_mode=False (Lambda layers run code)",
  },
  {
    id: "code-trust-remote",
    cwe: "CWE-94",
    families: ["py"],
    kind: "call",
    target: /\.from_pretrained$|^(?:transformers\.)?pipeline$|^(?:AutoModel\w*|AutoTokenizer|AutoConfig)\.from_pretrained$/,
    requireOption: { name: "trust_remote_code", value: /^True$/ },
    when: "always",
    title: "Model loaded with trust_remote_code=True (runs the repository's Python code)",
  },
  {
    id: "deser",
    cwe: "CWE-502",
    families: ["java"],
    kind: "new",
    target: /^(?:ObjectInputStream|XMLDecoder)$/,
    when: "always",
    title: "Java native / XMLDecoder deserialization",
  },
  {
    id: "deser",
    cwe: "CWE-502",
    families: ["java"],
    kind: "call",
    target: /(?:xstream|xStream|XStream\(\))\.fromXML$|(?:yaml|new Yaml\(\))\.load$|\.enableDefaultTyping$|\.activateDefaultTyping$/,
    when: "always",
    title: "Unsafe deserialization API",
  },
  {
    id: "deser",
    cwe: "CWE-502",
    families: ["js"],
    kind: "call",
    target: /(?:^|\.)unserialize$|^(?:funcster|serialize)\.\w+$/,
    args: [0],
    when: "always",
    title: "Unsafe deserialization API (node-serialize style)",
  },

  // ─── CWE-918 Server-side request forgery ─────────────────────────────────
  {
    id: "ssrf",
    cwe: "CWE-918",
    families: ["js"],
    kind: "call",
    target: /^(?:fetch|axios|got|request|needle|superagent|undici\.request|axios\.(?:get|post|put|patch|delete|head|request)|got\.(?:get|post|put|patch|delete|stream)|https?\.(?:get|request)|superagent\.(?:get|post|put|delete)|request\.(?:get|post|put|delete))$/,
    args: [0],
    safePrefix: /^[a-z][a-z0-9+.-]*:\/\/[^/?#]+[/?#]/i,
    when: "tainted",
    title: "Request input chooses an outbound request URL",
  },
  {
    id: "ssrf",
    cwe: "CWE-918",
    families: ["py"],
    kind: "call",
    target: /^(?:requests|httpx|session|s|client)\.(?:get|post|put|patch|delete|head|options|request|stream)$|^(?:urlopen|urllib\.request\.urlopen|urllib2\.urlopen|request\.urlopen|http\.client\.HTTPConnection|aiohttp\.request)$/,
    keyword: "url",
    safePrefix: /^[a-z][a-z0-9+.-]*:\/\/[^/?#]+[/?#]/i,
    when: "tainted",
    title: "Request input chooses an outbound request URL",
  },
  {
    id: "ssrf",
    cwe: "CWE-918",
    families: ["java"],
    kind: "new",
    target: /^(?:URL|java\.net\.URL|HttpGet|HttpPost|HttpPut|HttpDelete)$/,
    safePrefix: /^[a-z][a-z0-9+.-]*:\/\/[^/?#]+[/?#]/i,
    when: "tainted",
    title: "Request input chooses an outbound request URL",
  },
  {
    id: "ssrf",
    cwe: "CWE-918",
    families: ["java"],
    kind: "call",
    target: /^URI\.create$|\.(?:getForObject|getForEntity|postForObject|postForEntity|exchange)$|\.uri$/,
    args: [0],
    safePrefix: /^[a-z][a-z0-9+.-]*:\/\/[^/?#]+[/?#]/i,
    when: "tainted",
    title: "Request input chooses an outbound request URL",
  },
  {
    id: "ssrf",
    cwe: "CWE-918",
    families: ["go"],
    kind: "call",
    target: /^http\.(?:Get|Post|Head|PostForm|NewRequest|NewRequestWithContext)$|(?:^|\.)(?:\w*[hH]ttp\w*|\w*(?:Http|HTTP)?[cC]lient|resty|R\(\))\.(?:Get|Post|Head)$/,
    // Clients of something else: a cache, a cluster, a database.
    notTarget: /(?:redis|cache|kube|k8s|etcd|db|store|mongo|consul|vault)\w*\.(?:Get|Post|Head)$/i,
    safePrefix: /^[a-z][a-z0-9+.-]*:\/\/[^/?#]+[/?#]/i,
    when: "tainted",
    title: "Request input chooses an outbound request URL",
  },

  // ─── CWE-611 XML external entities ───────────────────────────────────────
  {
    id: "xxe-factory",
    cwe: "CWE-611",
    families: ["java"],
    kind: "call",
    target: /^(?:DocumentBuilderFactory|SAXParserFactory|XMLInputFactory|TransformerFactory|SAXTransformerFactory|SchemaFactory|XMLReaderFactory)\.(?:newInstance|newFactory|newDefaultInstance|createXMLReader)$|^SAXReader$/,
    fileLacks: /disallow-doctype-decl|external-general-entities|FEATURE_SECURE_PROCESSING|SUPPORT_DTD|IS_SUPPORTING_EXTERNAL_ENTITIES|ACCESS_EXTERNAL_DTD|setExpandEntityReferences\s*\(\s*false|setEntityResolver/,
    when: "always",
    title: "XML parser created without disabling external entities",
  },
  {
    id: "xxe-parser",
    cwe: "CWE-611",
    families: ["py"],
    kind: "call",
    target: /^(?:etree\.XMLParser|lxml\.etree\.XMLParser|XMLParser)$/,
    requireOption: { name: "resolve_entities", value: /^True$/ },
    when: "always",
    title: "XML parser with entity resolution enabled",
  },
  {
    id: "xxe-sax",
    cwe: "CWE-611",
    families: ["py"],
    kind: "call",
    target: /\.setFeature$/,
    args: [0],
    literalRe: /external_ges|feature_external/,
    when: "always",
    title: "SAX parser with external entities enabled",
  },
  {
    id: "xxe-libxml",
    cwe: "CWE-611",
    families: ["js"],
    kind: "call",
    target: /(?:^|\.)(?:parseXml|parseXmlString|parseXmlAsync)$/,
    requireOption: { name: "noent", value: /^true$/ },
    when: "always",
    title: "libxmljs parse with entity substitution (noent: true)",
  },

  // ─── CWE-601 Open redirect ───────────────────────────────────────────────
  {
    id: "redirect",
    cwe: "CWE-601",
    families: ["js"],
    kind: "call",
    target: /^(?:res|response|reply|ctx)\.redirect$/,
    safePrefix: /^(?:\/(?![/\\])|[a-z][a-z0-9+.-]*:\/\/[^/?#]+[/?#])/i,
    when: "tainted",
    title: "Request input used as a redirect target",
  },
  {
    id: "redirect-dom",
    cwe: "CWE-601",
    families: ["js"],
    kind: "assign",
    target: /^(?:window\.|document\.)?location(?:\.href)?$/,
    safePrefix: /^(?:\/(?![/\\])|[a-z][a-z0-9+.-]*:\/\/[^/?#]+[/?#])/i,
    when: "tainted",
    title: "Request input used as a redirect target",
  },
  {
    id: "redirect",
    cwe: "CWE-601",
    families: ["py"],
    kind: "call",
    target: /^(?:redirect|HttpResponseRedirect|HttpResponsePermanentRedirect|RedirectResponse|flask\.redirect)$|^self\.redirect$/,
    args: [0],
    keyword: "url",
    safePrefix: /^(?:\/(?![/\\])|[a-z][a-z0-9+.-]*:\/\/[^/?#]+[/?#])/i,
    when: "tainted",
    title: "Request input used as a redirect target",
  },
  {
    id: "redirect",
    cwe: "CWE-601",
    families: ["java"],
    kind: "call",
    target: /\.sendRedirect$/,
    safePrefix: /^(?:\/(?![/\\])|[a-z][a-z0-9+.-]*:\/\/[^/?#]+[/?#])/i,
    when: "tainted",
    title: "Request input used as a redirect target",
  },
  {
    id: "redirect",
    cwe: "CWE-601",
    families: ["go"],
    kind: "call",
    target: /^(?:http\.Redirect|c\.Redirect)$/,
    safePrefix: /^(?:\/(?![/\\])|[a-z][a-z0-9+.-]*:\/\/[^/?#]+[/?#])/i,
    when: "tainted",
    title: "Request input used as a redirect target",
  },
];

/** CWE-798: variable / key names that suggest a credential. */
export const SECRET_NAME =
  /(?:^|_|\b)(?:pass(?:word|wd)?|pwd|secret|api_?key|apikey|access_?key|secret_?key|private_?key|auth_?token|access_?token|client_?secret|token|credentials?)$/i;

/** Well-known credential formats — flagged wherever they appear in a literal, unless it is a mask (`ghp_xxxxxxxx…`). */
export const SECRET_FORMATS: Array<{ id: string; re: RegExp; title: string }> = [
  { id: "aws-access-key", re: /\b(?:AKIA|ASIA)(?!(.)\1{7})[0-9A-Z]{16}\b/, title: "AWS access key ID in source" },
  { id: "github-token", re: /\bgh[pousr]_(?!(.)\1{7})[A-Za-z0-9]{36,}\b/, title: "GitHub token in source" },
  { id: "slack-token", re: /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/, title: "Slack token in source" },
  { id: "stripe-key", re: /\b(?:sk|rk)_live_(?!(.)\1{7})[A-Za-z0-9]{20,}\b/, title: "Stripe live secret key in source" },
  { id: "private-key", re: /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/, title: "Private key in source" },
  { id: "google-api-key", re: /\bAIza(?!(.)\1{7})[0-9A-Za-z_-]{35}\b/, title: "Google API key in source" },
];

/** Literal values that are obviously not real secrets. */
export const SECRET_PLACEHOLDER =
  /^(?:|changeme|change_me|password|secret|xxx+|\*+|todo|example|test|dummy|none|null|placeholder|your[_-].*|<.*>|\$\{.*\}|%\(.*\)s|\{\{.*\}\})$/i;
