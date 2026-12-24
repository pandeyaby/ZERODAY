/** `guard --antares`: a focused, never-blocking review that says when it did not run. */
import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { ANTARES_CWES, guard } from "../../src/guard/index.ts";
import { toAnnotations, toCodeQuality, toGuardSarif, toMarkdown, toText } from "../../src/guard/output.ts";

/** Stand-in for the Antares CLI: records its arguments and the files it was given, then flags three. */
function fakeCli(report: object = {}): { cli: string; seen: () => { argv: string[]; files: string[]; key?: string } } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "zd-guard-antares-"));
  const cli = path.join(dir, "antares");
  fs.writeFileSync(
    cli,
    `#!/usr/bin/env node
const fs = require("fs"), path = require("path"), a = process.argv.slice(2), tree = a[1];
const files = fs.readdirSync(tree, { recursive: true }).filter((f) => fs.statSync(path.join(tree, f)).isFile()).sort();
fs.writeFileSync(${JSON.stringify(path.join(dir, "seen.json"))}, JSON.stringify({ argv: a, files, key: process.env.ANTARES_API_KEY }));
const out = a[a.indexOf("--output") + 1]; fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, "report.json"), JSON.stringify({ findings: [
  { file_path: "src/admin.js", submission_rank: 1, cwe_ids: ["CWE-862"], title: "Route without a permission check\\n::error::x" },
  { file_path: "src/admin.js", submission_rank: 1, cwe_ids: ["CWE-287"], title: "Same file" },
  { file_path: "src/auth.js", submission_rank: 2, cwe_ids: ["CWE-862"], title: "Unchanged file" },
], summary: { tool_call_count: 5 }, ...${JSON.stringify(report)} }));
`,
  );
  fs.chmodSync(cli, 0o755);
  return { cli, seen: () => JSON.parse(fs.readFileSync(path.join(dir, "seen.json"), "utf8")) };
}

function repo(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "zd-guard-antares-repo-"));
  const git = (...a: string[]) => assert.equal(spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...a], { cwd: dir }).status, 0);
  const put = (f: string, body: string) => {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), body);
  };
  git("init", "-q");
  put("src/auth.js", "exports.check = () => true;\n");
  put("src/admin.js", `const { check } = require("./auth");\nmodule.exports = check;\n`);
  put("src/unrelated.js", "module.exports = 'not linked';\n");
  git("add", "-A");
  git("commit", "-qm", "base");
  put("src/admin.js", `const { check } = require("./auth");\napp.delete("/users/:id", (req, res) => remove(req.params.id));\n`);
  return dir;
}

describe("guard --antares", () => {
  let server: http.Server;
  let endpoint = "";
  before(async () => {
    server = http.createServer((q, r) => {
      r.statusCode = q.url === "/v1/models" ? 200 : 404;
      r.end(JSON.stringify({ data: [{ id: "fdtn-ai/antares-1b" }] }));
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    endpoint = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
  });
  after(() => server.close());

  it("reads the change and what it is linked to, suggests changed files only, and never blocks", async () => {
    const { cli, seen } = fakeCli();
    const r = await guard({ repo: repo(), antares: { cli, endpoint }, strict: true });
    assert.deepEqual(seen().files, ["src/admin.js", "src/auth.js"], "not the unrelated file");
    assert.equal(seen().argv[seen().argv.indexOf("--cwe") + 1], ANTARES_CWES.join(","));
    assert.equal(r.ok, true);
    assert.deepEqual(r.antares!.suggestions.map((s) => [s.file, s.cwes]), [["src/admin.js", ["CWE-287", "CWE-862"]]]);
    assert.equal(r.antares!.filesRead, 2);
    assert.deepEqual(r.notChecked, []);

    const text = toText(r);
    assert.match(text, /^src\/admin\.js:1: note: \[CWE-287, CWE-862\] Antares suggests a review/m);
    assert.match(toMarkdown(r), /They never block, may be wrong/);
    assert.match(toAnnotations(r), /^::notice file=src\/admin\.js/m);
    assert.doesNotMatch([text, toAnnotations(r), toMarkdown(r)].join("\n"), /^::error/m, "a model's text cannot forge a log command");
    // Machine-read reports carry what the rules found. A suggestion is not a finding.
    assert.equal(toCodeQuality(r).length, 0);
    assert.doesNotMatch(JSON.stringify(toGuardSarif(r)), /admin\.js/);
  });

  it("says so when the review broke off for some weaknesses, instead of passing as nothing found", async () => {
    // The shape of cisco-antares-cli 0.1.0: failures per CWE, not in summary.incomplete_reason.
    const { cli } = fakeCli({ findings: [], per_cwe_results: [
      { cwe_id: "CWE-862", finding_count: 0, error_message: "Model ended without an explicit final submission." },
      { cwe_id: "CWE-287", finding_count: 0, error_message: null },
    ] });
    const r = await guard({ repo: repo(), antares: { cli, endpoint } });
    assert.deepEqual(r.antares!.unfinished, ["CWE-862"]);
    assert.match(r.notChecked.join("\n"), /did not finish its review of CWE-862 \(Model ended/);
    assert.match(toMarkdown(r), /nothing to suggest in the changed files, but its review did not finish/);
  });

  it("drops what cannot be right: prototype pollution outside JavaScript, and test files", async () => {
    const dir = repo();
    fs.mkdirSync(path.join(dir, "tests"));
    fs.writeFileSync(path.join(dir, "app.py"), "x = 1\n");
    fs.writeFileSync(path.join(dir, "tests", "admin.test.js"), "t();\n");
    const at = (file_path: string, ...cwe_ids: string[]) => ({ file_path, cwe_ids, submission_rank: 1, title: "t" });
    const { cli } = fakeCli({ findings: [at("app.py", "CWE-1321"), at("app.py", "CWE-287", "CWE-1321"), at("src/admin.js", "CWE-1321"), at("tests/admin.test.js", "CWE-862")] });
    const r = await guard({ repo: dir, antares: { cli, endpoint } });
    assert.deepEqual(r.antares!.suggestions.map((s) => [s.file, s.cwes]), [["app.py", ["CWE-287"]], ["src/admin.js", ["CWE-1321"]]]);
  });

  it("says that it read nothing when the change has no source file", async () => {
    const dir = repo();
    spawnSync("git", ["checkout", "-q", "-f", "."], { cwd: dir });
    spawnSync("git", ["clean", "-qfd"], { cwd: dir });
    fs.writeFileSync(path.join(dir, "NOTES.md"), "hello\n");
    const readsNothing = async () => {
      const r = await guard({ repo: dir, antares: { cli: "/nonexistent/antares", endpoint } });
      assert.equal(r.antares?.filesRead, 0);
      assert.match(toText(r), /read 0 files/);
    };
    await readsNothing();
    fs.mkdirSync(path.join(dir, "dist"));
    fs.writeFileSync(path.join(dir, "dist", "main.js"), "x();\n");
    await readsNothing();
  });

  it("says so when Antares did not run, instead of passing as reviewed", async () => {
    const dead = "http://127.0.0.1:9/v1";
    for (const antares of [{ cli: fakeCli().cli, endpoint: dead }, { cli: "/nonexistent/antares", endpoint }, { cli: fakeCli().cli, endpoint: "https://gpu.example.com/v1" }]) {
      const r = await guard({ repo: repo(), antares });
      assert.equal(r.antares, undefined);
      assert.match(r.notChecked.join("\n"), /^Antares review did not run: /m);
      assert.match(toText(r), /PARTIAL/);
    }
  });

  it("is not used unless asked for", async () => {
    const r = await guard({ repo: repo() });
    assert.equal(r.antares, undefined);
    assert.doesNotMatch(toText(r), /Antares/);
  });
});
