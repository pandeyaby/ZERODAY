/** Supply-chain rules for the workflows and the published Action. */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const dir = path.join(root, ".github/workflows");
const workflows = fs.readdirSync(dir).filter((f) => /\.ya?ml$/.test(f)).map((f) => path.join(dir, f));
const actions = fs.readdirSync(path.join(root, ".github/actions")).map((d) => path.join(root, ".github/actions", d, "action.yml"));
const read = (f: string) => fs.readFileSync(f, "utf8");
const uses = (text: string) => [...text.matchAll(/^\s*(?:- )?uses:\s*(\S+)(.*)$/gm)].map((m) => ({ ref: m[1]!, rest: m[2]! }));

describe("workflow hardening", () => {
  it("pins every third-party action to a commit, with its version in a comment", () => {
    let seen = 0;
    for (const file of [...workflows, ...actions]) {
      for (const { ref, rest } of uses(read(file))) {
        if (ref.startsWith("./")) continue;
        seen++;
        assert.match(ref, /@[0-9a-f]{40}$/, `${path.basename(file)}: ${ref}`);
        assert.match(rest, /# v\d+\.\d+\.\d+/, `${path.basename(file)}: ${ref} needs a "# vX.Y.Z" comment`);
      }
    }
    assert.ok(seen > 40, `found ${seen} uses`);
  });

  it("gives workflows read-only tokens by default and keeps them out of the checkout", () => {
    for (const file of workflows) {
      const text = read(file);
      const name = path.basename(file);
      assert.match(text, /^permissions:\n {2}contents: read\n(?! )/m, `${name}: top level must be contents: read only`);
      const checkouts = text.match(/uses: actions\/checkout@/g)?.length ?? 0;
      assert.equal(text.match(/persist-credentials: false/g)?.length ?? 0, checkouts, `${name}: persist-credentials`);
      assert.doesNotMatch(text, /^\s*pull_request_target:/m, name);
    }
  });

  it("audits dependencies on a schedule and before a release", () => {
    const audit = read(path.join(dir, "dependency-audit.yml"));
    assert.match(audit, /schedule:/);
    assert.match(audit, /npm audit --audit-level=high/);
    assert.match(read(path.join(dir, "release.yml")), /npm audit --omit=dev --audit-level=high/);
  });
});
