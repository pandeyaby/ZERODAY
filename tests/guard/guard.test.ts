/**
 * `zeroday guard` on real git repositories: only what a change introduces is
 * reported, and code that was not checked is never reported as clean.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { guard, GuardError, type GuardResult } from "../../src/guard/index.ts";
import { toAnnotations, toCodeQuality, toGuardSarif, toMarkdown, toText } from "../../src/guard/output.ts";
import { isValidSarifShape } from "../../src/locate/sarif.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const SQL = (v: string) => `app.get("/${v}", (req, res) => {\n  db.query("SELECT * FROM ${v} WHERE id = " + req.query.${v});\n});\n`;

function git(dir: string, ...args: string[]): string {
  const r = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...args], { cwd: dir, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim();
}
function write(dir: string, files: Record<string, string>): void {
  for (const [rel, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), body);
  }
}
function repo(files: Record<string, string>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "zd-guard-test-"));
  git(dir, "init", "-q", "-b", "main");
  write(dir, files);
  git(dir, "add", "-A");
  git(dir, "commit", "-qm", "base");
  return dir;
}
const where = (r: GuardResult) => r.findings.map((f) => `${f.file}:${f.line} ${f.cwe}`);

describe("guard: only what the change introduces", () => {
  it("does not block an unrelated edit to a file with an old finding", async () => {
    const dir = repo({ "src/a.js": SQL("old") });
    write(dir, { "src/a.js": `// header\n\n${SQL("old")}app.listen(1);\n` });
    const r = await guard({ repo: dir });
    assert.deepEqual([r.ok, where(r), r.existing], [true, [], 1]);
  });

  it("reports a second finding of the same kind added to that file", async () => {
    const dir = repo({ "src/a.js": SQL("old") });
    write(dir, { "src/a.js": SQL("old") + SQL("fresh") });
    const r = await guard({ repo: dir });
    assert.deepEqual([r.ok, where(r)], [false, ["src/a.js:5 CWE-89"]]);
  });

  it("follows a rename and counts fixes", async () => {
    const dir = repo({ "src/a.js": SQL("x") + "// one\n// two\n// three\n// four\n", "src/b.js": SQL("gone") });
    git(dir, "mv", "src/a.js", "src/moved.js");
    write(dir, { "src/b.js": "module.exports = 1;\n" });
    git(dir, "add", "-A");
    const r = await guard({ repo: dir, staged: true });
    assert.deepEqual([r.ok, where(r), r.existing, r.fixed], [true, [], 1, 1]);
  });

  it("finds request input that reaches an unchanged file", async () => {
    const dir = repo({
      "src/run.js": `const { exec } = require("child_process");\nfunction run(cmd) { exec("ping " + cmd); }\nmodule.exports = { run };\n`,
      "src/route.js": `const { run } = require("./run");\napp.get("/p", (req, res) => { run("localhost"); });\n`,
    });
    write(dir, { "src/route.js": `const { run } = require("./run");\napp.get("/p", (req, res) => { run(req.query.host); });\n` });
    const r = await guard({ repo: dir });
    assert.equal(r.ok, false, toText(r));
    assert.ok(r.findings.some((f) => f.cwe === "CWE-78" && f.blocking));
  });

  it("--staged checks the index, not the working tree", async () => {
    const dir = repo({ "src/a.js": "module.exports = 1;\n" });
    write(dir, { "src/a.js": SQL("bad") });
    git(dir, "add", "-A");
    write(dir, { "src/a.js": "module.exports = 2;\n" });
    assert.equal((await guard({ repo: dir, staged: true })).ok, false);
    assert.equal((await guard({ repo: dir })).ok, true);
    git(dir, "reset", "-q", "--hard");
    write(dir, { "src/new.js": SQL("bad") });
    assert.equal((await guard({ repo: dir, staged: true })).ok, true, "unstaged file is not part of the commit");
  });

  it("--since uses the merge base, so the target branch moving on does not matter", async () => {
    const dir = repo({ "src/a.js": "module.exports = 1;\n" });
    git(dir, "checkout", "-qb", "feature");
    write(dir, { "src/f.js": SQL("feature") });
    git(dir, "add", "-A");
    git(dir, "commit", "-qm", "feature");
    git(dir, "checkout", "-q", "main");
    write(dir, { "src/m.js": SQL("main") });
    git(dir, "add", "-A");
    git(dir, "commit", "-qm", "main moved");
    git(dir, "checkout", "-q", "feature");
    assert.deepEqual(where(await guard({ repo: dir, since: "main" })), ["src/f.js:2 CWE-89"]);
  });

  it("checks a first commit, and the first push of a branch (all-zero ref)", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "zd-guard-first-"));
    git(dir, "init", "-q", "-b", "main");
    write(dir, { "a.js": SQL("first") });
    git(dir, "add", "-A");
    assert.equal((await guard({ repo: dir, staged: true })).ok, false);
    git(dir, "commit", "-qm", "first");
    assert.equal((await guard({ repo: dir, since: "0".repeat(40) })).ok, false);
  });

  it("warns about tests and medium confidence without blocking; --strict blocks the latter", async () => {
    const dir = repo({ "a.js": "module.exports = 1;\n" });
    write(dir, { "tests/a.test.js": SQL("t"), "lib/q.js": `function q(id) { return db.query("SELECT * FROM t WHERE id = " + id); }\n` });
    const r = await guard({ repo: dir });
    assert.equal(r.ok, true);
    assert.equal(r.findings.length, 2);
    assert.equal(r.inTests, 0);
    const strict = await guard({ repo: dir, strict: true });
    assert.deepEqual(strict.findings.filter((f) => f.blocking).map((f) => f.file), ["lib/q.js"]);
  });
});

describe("guard: weaker findings in tests", () => {
  const files = {
    "tests/db.test.js": `function q(id) { return db.query("SELECT * FROM t WHERE id = " + id); }\n`,
    "tests/aws.test.js": `const id = "AKIA${"ABCDEFGH23456789"}";\n`,
  };
  it("are counted, not listed; a real key is listed; --strict lists all and blocks on neither", async () => {
    const dir = repo({ "a.js": "module.exports = 1;\n" });
    write(dir, files);
    const r = await guard({ repo: dir });
    assert.deepEqual([r.ok, r.inTests, r.findings.map((f) => f.file)], [true, 1, ["tests/aws.test.js"]]);
    assert.match(toText(r), /1 weaker finding in tests or vendored code not listed \(--strict\)/);
    const strict = await guard({ repo: dir, strict: true });
    assert.deepEqual([strict.ok, strict.inTests, strict.findings.length], [true, 0, 2]);
  });
});

describe("guard: accepted findings", () => {
  const bad = `  db.query("SELECT * FROM t WHERE id = " + req.query.id);\n});\n`;
  const open = `app.get("/", (req, res) => {\n`;
  it("needs the right CWE and a reason, and stays visible", async () => {
    const dir = repo({ "a.js": "module.exports = 1;\n" });
    for (const [comment, ok] of [
      ["// zeroday-ignore CWE-89: id is checked by the gateway", true],
      ["// zeroday-ignore CWE-89", false],
      ["// zeroday-ignore CWE-79: wrong kind", false],
    ] as const) {
      write(dir, { "a.js": `${open}  ${comment}\n${bad}` });
      const r = await guard({ repo: dir });
      assert.equal(r.ok, ok, comment);
      if (ok) {
        assert.equal(r.suppressed[0]!.reason, "id is checked by the gateway");
        assert.match(toMarkdown(r), /Accepted in this change/);
      }
    }
  });
});

describe("guard: never clean when it did not look", () => {
  it("lists changed files the rules cannot read, fully or partly", async () => {
    const dir = repo({ "a.js": "module.exports = 1;\n" });
    write(dir, { "main.rs": "fn main() {}\n", "x.php": "<?php echo 1;\n", "vendor/v.js": "1;\n", "big.js": `// ${"x".repeat(600 * 1024)}\n` });
    const r = await guard({ repo: dir });
    const text = r.notChecked.join("\n");
    assert.match(text, /main\.rs: no rules for this language/);
    assert.match(text, /x\.php: not checked for .*CWE-78/);
    assert.match(text, /vendor\/v\.js: skipped/);
    assert.match(text, /big\.js: skipped/);
    assert.match(toText(r), /PARTIAL/);
  });

  it("reports unread languages even when nothing else changed", async () => {
    const dir = repo({ "a.js": "module.exports = 1;\n" });
    write(dir, { "main.rs": "fn main() {}\n" });
    assert.match((await guard({ repo: dir })).notChecked.join(), /main\.rs/);
  });

  it("throws on a missing ref, unrelated history, an option-like ref and a non-repository", async () => {
    const dir = repo({ "a.js": "1;\n" });
    await assert.rejects(() => guard({ repo: dir, since: "origin/nope" }), /ref not found[\s\S]*fetch-depth: 0/);
    const out = path.join(os.tmpdir(), `zd-guard-inject-${process.pid}`);
    await assert.rejects(() => guard({ repo: dir, since: `--output=${out}` }), GuardError);
    assert.equal(fs.existsSync(out), false);
    await assert.rejects(() => guard({ repo: fs.mkdtempSync(path.join(os.tmpdir(), "zd-norepo-")) }), GuardError);
  });
});

describe("guard: hostile changes", () => {
  it("does not read through links, and leaves the repository untouched", async () => {
    const secret = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "zd-out-")), "s.js");
    fs.writeFileSync(secret, SQL("outside"));
    const dir = repo({ "a.js": "1;\n" });
    fs.symlinkSync(secret, path.join(dir, "link.js"));
    git(dir, "add", "-A");
    const before = git(dir, "status", "--porcelain") + git(dir, "write-tree");
    for (const staged of [true, false]) {
      const r = await guard({ repo: dir, staged });
      assert.deepEqual(where(r), []);
    }
    assert.equal(git(dir, "status", "--porcelain") + git(dir, "write-tree"), before);
  });

  it("file names cannot forge log commands or Markdown, and secrets are not echoed", async () => {
    const dir = repo({ "a.js": "1;\n" });
    write(dir, { "x\n::error::forged,`|.js": SQL("n"), "conf.js": `const password = "Tr0ub4dor&3xyz";\n` });
    const r = await guard({ repo: dir });
    const all = [toText(r), toAnnotations(r), toMarkdown(r), JSON.stringify(toGuardSarif(r)), JSON.stringify(r)].join("\n");
    assert.doesNotMatch(all, /^\s*::error::forged/m);
    assert.doesNotMatch(all, /Tr0ub4dor/);
    assert.ok(r.findings.some((f) => f.cwe === "CWE-798"));
  });
});

describe("guard: outputs and exit codes", () => {
  const cli = (cwd: string, ...args: string[]) => {
    const env: NodeJS.ProcessEnv = { ...process.env, FORCE_COLOR: "0" };
    delete env.GITHUB_ACTIONS;
    delete env.GITHUB_STEP_SUMMARY;
    return spawnSync(process.execPath, [path.join(root, "bin/zeroday.mjs"), "guard", ...args], { cwd, encoding: "utf8", env });
  };
  it("exit 0 / 1 / 2 and writes every report", async () => {
    const dir = repo({ "a.js": "module.exports = 1;\n" });
    assert.equal(cli(dir).status, 0);
    write(dir, { "main.rs": "fn main() {}\n" });
    assert.equal(cli(dir).status, 0);
    assert.equal(cli(dir, "--fail-on-partial").status, 2);
    write(dir, { "b.js": SQL("b") });
    const out = fs.mkdtempSync(path.join(os.tmpdir(), "zd-guard-out-"));
    const r = cli(dir, "--output", out);
    assert.equal(r.status, 1, r.stderr);
    assert.match(r.stdout, /^b\.js:2: error: \[CWE-89\] /m);
    assert.equal(cli(dir, "--since", "nope").status, 2);
    assert.ok(isValidSarifShape(JSON.parse(fs.readFileSync(path.join(out, "guard.sarif"), "utf8"))));
    const quality = JSON.parse(fs.readFileSync(path.join(out, "gl-code-quality-report.json"), "utf8")) as ReturnType<typeof toCodeQuality>;
    assert.deepEqual((quality[0] as { location: unknown }).location, { path: "b.js", lines: { begin: 2 } });
  });
});
