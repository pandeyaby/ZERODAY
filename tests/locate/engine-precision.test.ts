/**
 * Mistakes found by running `zeroday guard` on real commits (docs/guard-benchmark.md).
 * Code here is reduced to the shape that mattered.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { analyzeProject, analyzeSource } from "../../src/locate/engine/analyze";
import type { LangId } from "../../src/locate/engine/grammar";
import { scanFileForCwe89 } from "../../src/locate/rules/cwe-89";
import type { WalkedFile } from "../../src/locate/rules/walk";

const scores = async (lang: LangId, cwe: string, source: string) =>
  (await analyzeSource(lang, source, new Set([cwe]))).map((h) => h.score);
const high = async (lang: LangId, cwe: string, source: string) => (await scores(lang, cwe, source)).some((s) => s >= 85);

describe("engine: request input that does not choose the server", () => {
  it("is a warning when it only follows a host the application chose", async () => {
    const s = await scores("typescript", "CWE-918", "app.get('/', (req, res) => { fetch(`${API}/users/${req.query.id}`); });\nconst API = load();");
    assert.deepEqual(s, [72]);
    assert.deepEqual(await scores("typescript", "CWE-918", "const base = load(); app.get('/', (req, res) => { const u = new URL(base + '/u/' + req.query.id); fetch(u.toString()); });"), [72]);
  });
  it("is nothing when it is also escaped", async () => {
    assert.deepEqual(await scores("typescript", "CWE-918", "const base = load(); app.get('/', (req, res) => { fetch(`${base}/users/${encodeURIComponent(req.query.id)}`); });"), []);
    assert.deepEqual(await scores("typescript", "CWE-918", "async function f(q) { const p = new URLSearchParams({ q }); await fetch(`${this.url}/search?${p.toString()}`); }"), []);
  });
  it("still blocks when it can choose the host", async () => {
    for (const url of ["req.query.url", "`https://${req.query.host}/x`", "`https://${prefix}${req.query.host}/x`", "`${req.query.base}/x`", "encodeURIComponent(req.query.url)", "ok ? `${base}/x/${req.query.id}` : req.query.url"]) {
      assert.ok(await high("typescript", "CWE-918", `const base = load(); app.get('/', (req, res) => { fetch(${url}); });`), url);
    }
  });
});

describe("engine: calls that only look dangerous", () => {
  it("Go: .Get() of a store is not an HTTP request, that of a client is", async () => {
    const go = (call: string) => `package a\nfunc h(w http.ResponseWriter, r *http.Request) { ${call} }`;
    assert.deepEqual(await scores("go", "CWE-918", go(`store.Users.Get(r.URL.Query().Get("u"))`)), []);
    assert.deepEqual(await scores("go", "CWE-918", go(`redisClient.Get(r.URL.Query().Get("u"))`)), []);
    for (const c of ["http", "client", "s.httpClient", "h.client", "http.DefaultClient"]) {
      assert.ok(await high("go", "CWE-918", go(`${c}.Get(r.URL.Query().Get("u"))`)), c);
    }
  });
  it("a callback is not a string to evaluate", async () => {
    assert.deepEqual(await scores("javascript", "CWE-94", "app.get('/', (req, res) => { setTimeout(() => { send(req.path); }, 10); });"), []);
    assert.ok(await high("javascript", "CWE-94", "app.get('/', (req, res) => { setTimeout(req.query.code, 10); });"));
  });
  it("FastAPI returns JSON, not a page, unless told otherwise", async () => {
    const app = (deco: string) => `from fastapi import FastAPI\n@app.get('/x'${deco})\ndef x(id: str):\n  return f"<b>{id}</b>"`;
    assert.deepEqual(await scores("python", "CWE-79", app("")), []);
    assert.ok(await high("python", "CWE-79", app(", response_class=HTMLResponse")));
    assert.ok(await high("python", "CWE-79", app("").replace("fastapi import FastAPI", "flask import Flask")));
  });
  it("markup inside a record is not a page", async () => {
    const add = (what: string) => `def f():\n  out = []\n  out.append(${what})\n  return out`;
    assert.deepEqual(await scores("python", "CWE-79", add(`{"role": "<b>", "text": request.args["q"]}`)), []);
    assert.ok(await high("python", "CWE-79", add(`"<b>" + request.args["q"]`)));
  });
  it("a private key has a body", async () => {
    assert.deepEqual(await scores("python", "CWE-798", `print("Is it surrounded by '-----BEGIN PRIVATE KEY-----' and\\n markers?")`), []);
    const body = "MIIEvQIBADANBgkqhkiG9w0BAQEFAASC" + "A".repeat(30);
    assert.deepEqual(await scores("python", "CWE-798", `K = """-----BEGIN PRIVATE KEY-----\n${body}\n"""`), [85]);
    assert.deepEqual(await scores("javascript", "CWE-798", `const k = "-----BEGIN RSA PRIVATE KEY-----\\n${body}";`), [85]);
  });
  it("a masked token is not a token", async () => {
    assert.deepEqual(await scores("tsx", "CWE-798", `const a = <Input placeholder="ghp_${"x".repeat(36)}" />;`), []);
    assert.ok(await high("tsx", "CWE-798", `const a = <Input value="ghp_${"a1B2".repeat(9)}" />;`));
  });
  it("English is not SQL, in the languages read line by line", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "zd-sql-"));
    const found = (file: string, line: string) => {
      fs.writeFileSync(path.join(dir, file), line);
      return scanFileForCwe89({ absPath: path.join(dir, file), relPath: file, bytes: line.length } as WalkedFile).length > 0;
    };
    assert.equal(found("a.rb", 'prompt("Update #{name} from #{a} to #{b}?")'), false);
    assert.equal(found("a.cs", 'Log($"Delete {name}?");'), false);
    assert.equal(found("a.php", '$m = "Select $name please";'), false);
    assert.ok(found("a.rb", 'q("select * from t where id = #{id}")'));
    assert.ok(found("a.rb", 'q("update t set a = #{id}")'));
    assert.ok(found("a.cs", 'Run($"SELECT * FROM T WHERE Id = {id}");'));
    assert.ok(found("a.php", '$q = "delete from t where id = $id";'));
  });
  it("a value equal to one the application had is not request input", async () => {
    const go = (body: string) => `package a\nfunc h(c echo.Context) { next := c.FormValue("next")\n ${body} }`;
    assert.deepEqual(await scores("go", "CWE-601", go(`for _, d := range trusted { if d != "*" && next == d { c.Redirect(303, next) } }`)), []);
    assert.ok(await high("go", "CWE-601", go(`if next != "" { c.Redirect(303, next) }`)));
    assert.ok(await high("go", "CWE-601", go(`if a == b || next == d { c.Redirect(303, next) }`)));
    assert.ok(await high("go", "CWE-601", go(`if next == d { log(next) }\n c.Redirect(303, next)`)));
  });
  it("requests made up by a test do not reach the code it tests", async () => {
    const lib = { relPath: "a/run.go", lang: "go" as const, source: "package a\nfunc Run(q string) { db.Query(\"SELECT * FROM t WHERE a = \" + q) }" };
    const caller = (relPath: string) => ({ relPath, lang: "go" as const, source: "package a\nfunc h(w http.ResponseWriter, r *http.Request) { Run(r.URL.Path) }" });
    const best = async (rel: string) => Math.max(...(await analyzeProject([lib, caller(rel)], new Set(["CWE-89"]))).hits.get("a/run.go")!.map((h) => h.score));
    assert.ok((await best("a/run_test.go")) < 85);
    assert.ok((await best("a/server.go")) >= 85);
  });
});

describe("engine: request input of common frameworks", () => {
  const cases: Array<[string, LangId, string, string]> = [
    ["Django class view", "python", "CWE-601", "class V(View):\n  def get(self, request):\n    return redirect(self.request.GET.get('next'))"],
    ["Tornado", "python", "CWE-601", "class H(RequestHandler):\n  def get(self):\n    self.redirect(self.get_argument('next', '/'))"],
    ["FastAPI", "python", "CWE-918", "@app.get('/x')\nasync def x(url: str = Query(...)):\n  return requests.get(url)"],
    ["Flask path parameter", "python", "CWE-22", "@app.route('/f/<path:name>')\ndef f(name):\n  return open(name).read()"],
    ["redirect by keyword", "python", "CWE-601", "@app.get('/x')\ndef x(request: Request):\n  return RedirectResponse(url=request.query_params.get('next'))"],
    ["Hono", "typescript", "CWE-601", "app.get('/', (c) => { location.href = c.req.query('next'); });"],
    ["Next.js route", "typescript", "CWE-918", "export async function POST(request: Request) { const { url } = await request.json(); return fetch(url); }"],
    ["Go 1.22 path value", "go", "CWE-918", "package a\nfunc h(w http.ResponseWriter, r *http.Request) { http.Get(r.PathValue(\"u\")) }"],
  ];
  for (const [name, lang, cwe, source] of cases) it(name, async () => assert.ok(await high(lang, cwe, source)));

  it("under any parameter name", async () => {
    const js = (code: string) => high("javascript", "CWE-78", `const cp = require("child_process");\n${code}`);
    assert.ok(await js(`a.get("/", (q, r) => { cp.exec("ls " + q.query.d); });`));
    assert.ok(await js(`router.use(function (rq, rs, next) { cp.exec("ls " + rq.body.d); });`));
    assert.ok(await js(`app.use((e, q, r, next) => { cp.exec("ls " + q.query.d); });`));
    assert.ok(await js(`http.createServer((q, r) => { cp.exec("ls " + q.url); });`));
    assert.ok(await js(`app.get("/", (q, r) => { const d = q.query.d; list.forEach((x) => cp.exec("ls " + d)); });`));
    assert.ok(await high("typescript", "CWE-78", `import cp from "child_process";\nexport function h(q: Request, r: Response) { cp.exec("ls " + q.query.d); }`));
    // The same shape on something that is not a request.
    assert.equal(await js(`app.get("/", (q, r) => { rows.map((q, i) => cp.exec("ls " + q.path)); });`), false);
    assert.equal(await js(`rows.forEach((q, i) => cp.exec("ls " + q.path));`), false);
    assert.equal(await js(`app.get("/", (q, r) => cp.exec("ls " + r.path));`), false);
    assert.equal(await js(`cache.get(key, (e, v) => cp.exec("ls " + e.path));`), false);

    const go = (param: string, use: string) => high("go", "CWE-918", `package a\nfunc h(w http.ResponseWriter, ${param}) { http.Get(${use}) }`);
    assert.ok(await go("rq *http.Request", `rq.FormValue("u")`));
    assert.ok(await go("gc *gin.Context", `gc.Query("u")`));
    assert.equal(await go("db *sql.DB", `db.Query("u")`), false);
  });

  it("not what the framework injects or converts", async () => {
    for (const p of ["n: int", "url=Depends(get_url)", "url: Annotated[str, Depends(get_url)]", "db: Session"]) {
      assert.equal(await high("python", "CWE-918", `@app.get('/x')\ndef x(${p}):\n  return requests.get(${p.split(/[:=]/)[0]})`), false, p);
    }
    assert.equal(await high("python", "CWE-918", "def x(url: str):\n  return requests.get(url)"), false);
  });
});
