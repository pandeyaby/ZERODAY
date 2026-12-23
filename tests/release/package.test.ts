/**
 * 0.7 release contract: npm CLI package manifest + single version source.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { absoluteReadmeLinks, buildManifest, NPM_PACKAGE_NAME } from "../../scripts/pack-cli.mjs";
import { ZERODAY_VERSION } from "../../src/version.ts";
import { toSarif } from "../../src/locate/sarif.ts";
import { runRulesLocalization } from "../../src/locate/index.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const rootPkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));

const rootLock = JSON.parse(fs.readFileSync(path.join(root, "package-lock.json"), "utf8"));

describe("npm CLI package (zeroday-cli)", () => {
  it("manifest is CLI-only: bin zeroday, deps commander + web-tree-sitter", () => {
    const m = buildManifest(rootPkg, rootLock);
    assert.equal(m.name, NPM_PACKAGE_NAME);
    assert.equal(m.version, rootPkg.version);
    assert.deepEqual(m.bin, { zeroday: "bin/zeroday.mjs" });
    assert.deepEqual(Object.keys(m.dependencies).sort(), ["commander", "web-tree-sitter"]);
    for (const [name, v] of Object.entries(m.dependencies)) {
      assert.match(v as string, /^\d+\.\d+\.\d+$/, `${name}: exact version, not a range`);
      assert.equal(v, rootLock.packages[`node_modules/${name}`].version, `${name}: the tested version`);
    }
    assert.ok(!("private" in m), "published manifest must not be private");
  });

  it("refuses a dependency that brings its own dependencies", () => {
    const lock = structuredClone(rootLock);
    lock.packages["node_modules/commander"].dependencies = { "left-pad": "^1.0.0" };
    assert.throws(() => buildManifest(rootPkg, lock), /commander now depends on left-pad/);
  });

  it("is published compiled and runs without tsx", () => {
    // Staged outside the repo, where neither tsx nor the TypeScript sources can be found.
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "zd-pack-"));
    const staged = path.join(dir, "package");
    execFileSync(process.execPath, [path.join(root, "scripts/pack-cli.mjs"), "--no-pack", "--out", staged], { encoding: "utf8" });
    assert.ok(fs.existsSync(path.join(staged, "cli/index.mjs")));
    assert.ok(!fs.existsSync(path.join(staged, "cli/index.ts")) && !fs.existsSync(path.join(staged, "src/version.ts")));
    fs.mkdirSync(path.join(dir, "node_modules"));
    for (const name of ["commander", "web-tree-sitter"]) {
      fs.cpSync(path.join(root, "node_modules", name), path.join(dir, "node_modules", name), { recursive: true });
    }
    const run = (...args: string[]) => execFileSync(process.execPath, [path.join(staged, "bin/zeroday.mjs"), ...args], { cwd: dir, encoding: "utf8" });
    assert.equal(run("--version").trim(), rootPkg.version);
    const out = run("locate", "--cwe", "CWE-89", "--rules", "--offline", "--repo", path.join(root, "fixtures/locate/rules-sample"), "--output", path.join(dir, "out"));
    assert.match(out, /Findings : 1/);

    // doctor checks what an installed CLI needs, not a clone's npm scripts.
    const doctor = () => {
      const r = spawnSync(process.execPath, [path.join(staged, "bin/zeroday.mjs"), "doctor", "--json"], { cwd: dir, encoding: "utf8" });
      return { status: r.status, checks: JSON.parse(r.stdout).checks as Array<{ id: string; ok: boolean; detail: string }> };
    };
    const healthy = doctor();
    assert.equal(healthy.status, 0, JSON.stringify(healthy.checks.filter((c) => !c.ok)));
    assert.deepEqual(healthy.checks.map((c) => c.id), ["node_runtime", "rules_engine", "gpu_evidence", "cassette_fixture", "git", "no_live_gpu"]);
    fs.rmSync(path.join(staged, "grammars/tree-sitter-go.wasm"));
    const broken = doctor();
    assert.equal(broken.status, 1);
    assert.match(broken.checks.find((c) => c.id === "rules_engine")!.detail, /missing: go/);
  });

  it("bin launcher exists and is executable", () => {
    const bin = path.join(root, "bin/zeroday.mjs");
    assert.ok(fs.existsSync(bin));
    assert.ok(fs.statSync(bin).mode & 0o111, "bin/zeroday.mjs must be executable");
    assert.equal(rootPkg.bin.zeroday, "./bin/zeroday.mjs");
  });
});

describe("single version source", () => {
  it("ZERODAY_VERSION matches package.json and SARIF driver version", async () => {
    assert.equal(ZERODAY_VERSION, rootPkg.version);
    const result = await runRulesLocalization(
      { kind: "cwe", id: "CWE-89", cweId: "CWE-89" },
      path.join(root, "fixtures/locate/rules-sample"),
    );
    assert.equal(toSarif(result).runs[0].tool.driver.version, rootPkg.version);
  });

  it("no hardcoded semver version strings left in CLI / SARIF / health", () => {
    for (const rel of [
      "cli/index.ts",
      "src/locate/sarif.ts",
      "src/factory/inventory-reports.ts",
      "src/app/api/health/route.ts",
    ]) {
      const text = fs.readFileSync(path.join(root, rel), "utf8");
      // SARIF's own spec version ("2.1.0") is fine; tool / CLI / API versions are not.
      assert.doesNotMatch(
        text,
        /\.version\("\d+\.\d+\.\d+"\)|driver:\s*\{[^}]*?version:\s*"\d|ok: true,[^}]*?version:\s*"\d/,
        rel,
      );
    }
  });

  it("npm README links point at the release tag (npmjs.com has no repo around it)", () => {
    const md = absoluteReadmeLinks(
      '<a href="./docs/media/v.mp4"><img src="./docs/images/a.png" width="1"></a>\n![x](./docs/images/b.png)\n[`docs/demo.md`](./docs/demo.md) · [ext](https://osv.dev)',
      "1.2.3",
    );
    assert.match(md, /src="https:\/\/raw\.githubusercontent\.com\/pandeyaby\/ZERODAY\/v1\.2\.3\/docs\/images\/a\.png"/);
    assert.match(md, /\(https:\/\/raw\.githubusercontent\.com\/pandeyaby\/ZERODAY\/v1\.2\.3\/docs\/images\/b\.png\)/);
    assert.match(md, /\(https:\/\/github\.com\/pandeyaby\/ZERODAY\/blob\/v1\.2\.3\/docs\/demo\.md\)/);
    assert.match(md, /href="https:\/\/github\.com\/pandeyaby\/ZERODAY\/blob\/v1\.2\.3\/docs\/media\/v\.mp4"/);
    assert.match(md, /\(https:\/\/osv\.dev\)/);
    assert.doesNotMatch(md, /\]\(\.\/|="\.\//);
  });

  it("package-lock.json version matches package.json (npm install must not rewrite it)", () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")) as { version: string };
    const lock = JSON.parse(fs.readFileSync(path.join(root, "package-lock.json"), "utf8")) as {
      version: string;
      packages: Record<string, { version?: string }>;
    };
    assert.equal(lock.version, pkg.version);
    assert.equal(lock.packages[""]?.version, pkg.version);
  });
});
