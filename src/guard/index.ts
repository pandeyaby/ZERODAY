/**
 * `zeroday guard` — check a change (commit, pull request, working tree) for
 * vulnerabilities it introduces.
 *
 * Scans the source tree before and after the change with every rules CWE and
 * reports only what is new. Files linked to the changed ones are analyzed too, so
 * request input that reaches a sink through an unchanged file is found, and
 * existing findings never block unrelated work: no baseline file to maintain.
 *
 * Offline and keyless. With `antares`, Antares also reads the changed files and
 * what they are linked to, for weaknesses the rules have no model of. It suggests
 * files to review and never blocks: it does not say whether the change caused them.
 */

import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { TreeCache } from "../locate/engine/analyze";
import { connectAntares, sweepAntares } from "../locate/antares-sweep";
import { allRuleHits, cwesNotCovering, type CodeHit } from "../locate/rules/index";
import { walkSourceFiles } from "../locate/rules/walk";
import { isLowPriorityPath } from "../locate/test-paths";
import { affectedFiles } from "./affected";
import { baseCommit, changes, isSource, openRepo, writeCommit, writeStaged, writeWorkingTree } from "./git";

export { GuardError } from "./git";

/** Request input traced to a sink: the "high confidence" operating point of docs/benchmark.md. */
export const BLOCK_SCORE = 85;

/**
 * What Antares is asked by default: the weaknesses without rules where it
 * measurably found more than the rules (docs/antares-benchmark.md): missing
 * authorization, broken authentication, ReDoS, prototype pollution.
 */
export const ANTARES_CWES = ["CWE-862", "CWE-287", "CWE-1333", "CWE-1321"];

export interface GuardAntaresOptions {
  endpoint?: string;
  model?: string;
  remoteInference?: boolean;
  cwes?: string[];
  /** Path of the Antares CLI (default: `antares` on PATH). */
  cli?: string;
}

export interface GuardOptions {
  repo: string;
  /** Compare with the merge base of this ref. Default: HEAD (uncommitted changes). */
  since?: string;
  /** Check exactly what is staged (pre-commit). */
  staged?: boolean;
  /** Analyze every file, not only those the change can affect (same result, slower). */
  full?: boolean;
  /** Block on lower-confidence findings too. */
  strict?: boolean;
  /** Also ask Antares to review the change. Needs an endpoint. */
  antares?: GuardAntaresOptions;
}

export interface GuardFinding {
  cwe: string;
  ruleId: string;
  file: string;
  line: number;
  endLine: number;
  title: string;
  note: string;
  confidence: "high" | "medium";
  /** Fails the check (exit 1). False: shown as a warning. */
  blocking: boolean;
  /** Stable across line shifts. */
  fingerprint: string;
}

export interface GuardResult {
  schema: "zeroday.guard/v1";
  needs_human: true;
  ok: boolean;
  scope: "staged" | "since" | "working-tree";
  base: string | null;
  filesChanged: number;
  findings: GuardFinding[];
  /** New findings accepted with a `zeroday-ignore` comment. */
  suppressed: Array<GuardFinding & { reason: string }>;
  /** New medium-confidence findings in test and vendored files: counted, not listed (`strict` lists them). */
  inTests: number;
  /** Findings that were already there before the change, in the files it can affect. */
  existing: number;
  /** Findings present before and gone now. */
  fixed: number;
  /** With `antares`: changed files it would have a reviewer read. Never blocking. */
  antares?: {
    model: string;
    cwes: string[];
    /** Files it could read: the changed ones and those linked to them. */
    filesRead: number;
    seconds: number;
    suggestions: Array<{ file: string; cwes: string[]; title: string }>;
    /** Weaknesses whose review broke off; also in `notChecked`. */
    unfinished: string[];
  };
  /** Changed code that was not, or not fully, checked. Never read as clean. */
  notChecked: string[];
}

interface Tree {
  root: string;
  hits: CodeHit[];
  scanned: Set<string>;
  failed: string[];
  truncated?: { limit: number };
}

const IGNORE = /zeroday-ignore\s+((?:CWE-\d+[\s,]*)+):\s*(\S.*)/i;

/** The reason in a `zeroday-ignore CWE-89: reason` comment on the finding's line or the line above. */
function ignoreReason(lines: string[], hit: CodeHit): string | null {
  for (let n = Math.max(1, hit.startLine - 1); n <= Math.min(hit.endLine, hit.startLine + 20); n++) {
    const m = IGNORE.exec(lines[n - 1] ?? "");
    if (m && m[1]!.toUpperCase().split(/[\s,]+/).includes(hit.cwe)) {
      return m[2]!.replace(/\s*(?:\*\/|-->|#})\s*$/, "").trim();
    }
  }
  return null;
}

/** Identity of a finding that survives line shifts and renames: rule + file + the flagged code. */
function keyed(tree: Tree, renamed?: Map<string, string>): Map<string, Array<{ hit: CodeHit; file: string; lines: string[] }>> {
  const cache = new Map<string, string[]>();
  const out = new Map<string, Array<{ hit: CodeHit; file: string; lines: string[] }>>();
  for (const hit of tree.hits) {
    let lines = cache.get(hit.filePath);
    if (!lines) {
      lines = fs.readFileSync(path.join(tree.root, hit.filePath), "utf8").split(/\r?\n/);
      cache.set(hit.filePath, lines);
    }
    const file = renamed?.get(hit.filePath) ?? hit.filePath;
    const code = lines.slice(hit.startLine - 1, hit.endLine).join(" ").replace(/\s+/g, " ").trim();
    const key = [hit.cwe, hit.ruleId, file, code].join("\0");
    const list = out.get(key) ?? [];
    list.push({ hit, file, lines });
    out.set(key, list);
  }
  return out;
}

const isHigh = (e: { hit: CodeHit }) => e.hit.score >= BLOCK_SCORE;
/** Orders "how bad" a line's findings are: high confidence first, then how many. */
const count = (list: Array<{ hit: CodeHit }> = []) => list.filter(isHigh).length * 1_000_000 + list.length;

export async function guard(opts: GuardOptions): Promise<GuardResult> {
  if (opts.staged && opts.since !== undefined) throw new Error("--staged and --since cannot be combined");
  const repo = openRepo(path.resolve(opts.repo));
  const base = baseCommit(repo, opts.since);
  const diff = changes(repo, base, opts.staged === true);
  const result: GuardResult = {
    schema: "zeroday.guard/v1",
    needs_human: true,
    ok: true,
    scope: opts.staged ? "staged" : opts.since !== undefined ? "since" : "working-tree",
    base,
    filesChanged: diff.changed.size,
    findings: [],
    suppressed: [],
    inTests: 0,
    existing: 0,
    fixed: 0,
    notChecked: [],
  };
  if (!diff.touchesSource) {
    result.notChecked = notChecked(diff.changed, { root: "", hits: [], scanned: new Set(), failed: [] });
    if (opts.antares) result.antares = nothingToRead(opts.antares);
    return result;
  }

  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "zeroday-guard-"));
  try {
    const beforeRoot = path.join(scratch, "before");
    const afterRoot = path.join(scratch, "after");
    fs.mkdirSync(beforeRoot);
    fs.mkdirSync(afterRoot);
    if (base) writeCommit(repo, base, beforeRoot, scratch);
    if (opts.staged) writeStaged(repo, afterRoot);
    else writeWorkingTree(repo, afterRoot);

    // go.mod names the module every Go import starts with: treat a change to it as global.
    const global = opts.full === true || [...diff.changed].some((f) => path.basename(f) === "go.mod");
    const roots = [beforeRoot, afterRoot];
    const affected = global ? undefined : affectedFiles(roots, roots.map((r) => walkSourceFiles(r).files.map((f) => f.relPath)));
    const seeds = new Set([...diff.changed, ...diff.gone]);
    // Most files are the same before and after the change: read them once.
    const trees: TreeCache = new Map();
    let after: Tree;
    let known: ReturnType<typeof keyed>;
    let current: ReturnType<typeof keyed>;
    for (;;) {
      const only = affected?.(seeds);
      after = { root: afterRoot, ...(await allRuleHits(afterRoot, only, trees)) };
      known = keyed({ root: beforeRoot, ...(await allRuleHits(beforeRoot, only, trees)) }, diff.renamed);
      current = keyed(after);
      if (!affected) break;
      // A dangerous call in an unchanged file may have been reachable already, from
      // a caller outside this set. Add the callers of such files before calling it new.
      const more = [...current].flatMap(([key, list]) => {
        const file = list[0]!.file;
        return seeds.has(file) || count(list) <= count(known.get(key)) ? [] : [file];
      });
      if (more.length === 0) break;
      for (const f of more) seeds.add(f);
    }

    for (const [key, list] of current) {
      const had = known.get(key) ?? [];
      const high = list.filter(isHigh);
      const medium = list.filter((e) => !isHigh(e));
      // The same line copied once more is one new finding. So is a line that was
      // only suspicious before and is now reached by request input: the change can
      // be in another file.
      const newHigh = Math.max(0, high.length - had.filter(isHigh).length);
      const newMedium = Math.max(0, list.length - had.length - newHigh);
      const fresh = [...high.slice(high.length - newHigh), ...medium.slice(medium.length - newMedium)];
      result.existing += list.length - fresh.length;
      fresh.forEach((entry, i) => {
        const { hit, file, lines } = entry;
        const finding: GuardFinding = {
          cwe: hit.cwe,
          ruleId: hit.ruleId,
          file,
          line: hit.startLine,
          endLine: hit.endLine,
          title: hit.title,
          note: hit.note,
          confidence: isHigh(entry) ? "high" : "medium",
          blocking: (isHigh(entry) || opts.strict === true) && !isLowPriorityPath(file),
          fingerprint: createHash("sha256").update(`${key}\0${had.length + i}`).digest("hex").slice(0, 32),
        };
        const reason = ignoreReason(lines, hit);
        if (reason) result.suppressed.push({ ...finding, blocking: false, reason });
        else if (finding.confidence === "medium" && !opts.strict && isLowPriorityPath(file)) result.inTests++;
        else result.findings.push(finding);
      });
    }
    for (const [key, list] of known) result.fixed += Math.max(0, list.length - (current.get(key)?.length ?? 0));

    result.findings.sort(
      (a, b) =>
        Number(b.blocking) - Number(a.blocking) ||
        Number(b.confidence === "high") - Number(a.confidence === "high") ||
        a.file.localeCompare(b.file) ||
        a.line - b.line,
    );
    result.notChecked = notChecked(diff.changed, after);
    if (opts.antares) await askAntares(opts.antares, result, { repo: repo.top, scratch, afterRoot, changed: diff.changed, affected: affected?.([...diff.changed, ...diff.gone]) });
    result.ok = !result.findings.some((f) => f.blocking);
    return result;
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
}

const JS_FILE = /\.(?:[cm]?[jt]sx?|vue|svelte)$/i;

const cwesFor = (o: GuardAntaresOptions): string[] => (o.cwes?.length ? o.cwes : ANTARES_CWES);

/** Only documents, or built files that are skipped: said so, rather than leaving Antares out. */
const nothingToRead = (o: GuardAntaresOptions): NonNullable<GuardResult["antares"]> =>
  ({ model: o.model ?? "fdtn-ai/antares-1b", cwes: cwesFor(o), filesRead: 0, seconds: 0, suggestions: [], unfinished: [] });

/** Adds Antares' suggestions to the result, or says that it did not run. */
async function askAntares(
  opts: GuardAntaresOptions,
  result: GuardResult,
  change: { repo: string; scratch: string; afterRoot: string; changed: Set<string>; affected?: Set<string> },
): Promise<void> {
  const cwes = cwesFor(opts);
  // The changed files and their neighbours, not the whole repository: less to
  // search through, and less code sent to the endpoint.
  const tree = path.join(change.scratch, "review");
  let filesRead = 0;
  for (const { relPath, absPath } of walkSourceFiles(change.afterRoot).files) {
    if (change.affected && !change.affected.has(relPath) && !change.changed.has(relPath)) continue;
    const to = path.join(tree, relPath);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(absPath, to);
    filesRead++;
  }
  if (filesRead === 0) {
    result.antares = nothingToRead(opts);
    return;
  }
  try {
    const antares = await connectAntares(opts);
    const t0 = Date.now();
    const r = sweepAntares(antares, { tree, repo: change.repo, outputDir: path.join(change.scratch, "antares"), cwes, timeoutMs: 20 * 60 * 1000 });
    const byFile = new Map<string, { file: string; cwes: string[]; title: string }>();
    for (const f of r.files) {
      if (!change.changed.has(f.filePath) || isLowPriorityPath(f.filePath)) continue;
      // Prototype pollution is a JavaScript weakness; the model names it in other languages too.
      const cweIds = f.cweIds.filter((c) => c !== "CWE-1321" || JS_FILE.test(f.filePath));
      if (f.cweIds.length > 0 && cweIds.length === 0) continue;
      const s = byFile.get(f.filePath) ?? { file: f.filePath, cwes: [], title: f.title };
      s.cwes = [...new Set([...s.cwes, ...cweIds])].sort();
      byFile.set(f.filePath, s);
    }
    result.antares = { model: antares.model, cwes, filesRead, seconds: Math.round((Date.now() - t0) / 1000), suggestions: [...byFile.values()], unfinished: r.unfinished };
    if (r.incomplete) result.notChecked.push(`Antares did not finish its review of ${r.incomplete}`);
  } catch (e) {
    result.notChecked.push(`Antares review did not run: ${(e as Error).message.split("\n")[0]}`);
  }
}

/** Changed source files the rules did not read, or read for some CWEs only. */
function notChecked(changed: Set<string>, after: Tree): string[] {
  const out: string[] = [];
  if (after.truncated) {
    out.push(`the scan stopped at ${after.truncated.limit} source files (raise ZERODAY_RULES_MAX_FILES)`);
  }
  const failed = new Set(after.failed);
  for (const file of [...changed].sort()) {
    if (UNREAD.test(file)) out.push(`${file}: no rules for this language`);
    if (!isSource(file) || file.toLowerCase().endsWith(".sql")) continue;
    if (failed.has(file)) out.push(`${file}: could not be analyzed`);
    else if (!after.scanned.has(file)) {
      out.push(`${file}: skipped (over 512 KiB, a link, or in a build / vendor folder)`);
    } else {
      const missing = cwesNotCovering(file);
      if (missing.length > 0) out.push(`${file}: not checked for ${missing.join(", ")} (no rules for this language)`);
    }
  }
  return out;
}

/** Program source in languages no rule reads. */
const UNREAD = /\.(?:c|cc|cpp|cxx|h|hpp|rs|kt|kts|scala|swift|m|mm|pl|pm|lua|ex|exs|erl|clj|groovy|dart|vb|fs|sh|bash|ps1|vue|svelte|jsp|erb|aspx|cshtml|sol)$/i;
