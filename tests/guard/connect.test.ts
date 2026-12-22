/** `zeroday connect`: what it writes, and that it never overwrites the user's own files. */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { connect, githubWorkflow, gitlabPipeline, hookScript, vscodeTasks } from "../../src/guard/connect.ts";
import { ZERODAY_VERSION } from "../../src/version.ts";

function repo(remote?: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "zd-connect-"));
  spawnSync("git", ["init", "-q", "-b", "main"], { cwd: dir });
  if (remote) spawnSync("git", ["remote", "add", "origin", remote], { cwd: dir });
  return dir;
}

describe("connect", () => {
  it("detects the host, is repeatable, and --dry-run writes nothing", () => {
    const dir = repo("https://github.com/acme/app.git");
    connect({ repo: dir, dryRun: true });
    assert.equal(fs.existsSync(path.join(dir, ".github")), false);
    assert.deepEqual(connect({ repo: dir }).steps.map((s) => `${s.target} ${s.status}`), ["hook created", "github created"]);
    assert.deepEqual(connect({ repo: dir }).steps.map((s) => s.status), ["unchanged", "unchanged"]);
    assert.ok(fs.statSync(path.join(dir, ".git/hooks/pre-commit")).mode & 0o100);
  });

  it("leaves existing files and links alone and says what to add", () => {
    const dir = repo();
    const outside = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "zd-connect-out-")), "tasks.json");
    fs.writeFileSync(outside, "{}");
    fs.mkdirSync(path.join(dir, ".vscode"));
    fs.symlinkSync(outside, path.join(dir, ".vscode/tasks.json"));
    fs.writeFileSync(path.join(dir, ".git/hooks/pre-commit"), "#!/bin/sh\nmine\n");
    fs.writeFileSync(path.join(dir, ".gitlab-ci.yml"), "stages: [test]\n");
    const { steps } = connect({ repo: dir, targets: ["hook", "gitlab", "vscode"] });
    assert.deepEqual(steps.filter((s) => s.status === "manual").map((s) => s.file), [".git/hooks/pre-commit", ".gitlab-ci.yml", ".vscode/tasks.json"]);
    assert.equal(fs.readFileSync(outside, "utf8"), "{}");
    assert.equal(fs.readFileSync(path.join(dir, ".git/hooks/pre-commit"), "utf8"), "#!/bin/sh\nmine\n");
    assert.equal(fs.readFileSync(path.join(dir, ".gitlab-ci.yml"), "utf8"), "stages: [test]\n");
  });

  it("pins this version, runs npx outside the checkout, and keeps CI read-only", () => {
    for (const text of [hookScript(), githubWorkflow(), gitlabPipeline()]) {
      assert.ok(text.includes(`cd / && `) && text.includes(`zeroday-cli@${ZERODAY_VERSION} guard`), text);
    }
    assert.match(githubWorkflow(), /permissions:\n {2}contents: read\n\n/);
    assert.match(githubWorkflow(), /uses: actions\/checkout@[0-9a-f]{40} /);
    assert.doesNotMatch(githubWorkflow().split("run:")[1]!, /\$\{\{/, "no expression inside the script");
    const matcher = (vscodeTasks() as { tasks: Array<{ problemMatcher: { pattern: { regexp: string } } }> }).tasks[0]!.problemMatcher.pattern.regexp;
    assert.deepEqual(new RegExp(matcher).exec("src/a.js:2: error: [CWE-89] t — n")?.slice(1), ["src/a.js", "2", "error", "CWE-89", "t — n"]);
  });
});
