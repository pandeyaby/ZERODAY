/** Sinks are recognized however the module was imported. */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { allRuleHits } from "../../src/locate/rules/index.ts";

const js = (setup: string, call: string) => `${setup}\napp.get("/n", (req, res) => { ${call}("ping " + req.query.host); });\n`;
const py = (setup: string, call: string, args = "'ping ' + request.args['h']") => `${setup}\nfrom flask import request\n@app.route('/x')\ndef x():\n    ${call}(${args})\n`;

const FOUND: Record<string, string> = {
  "inline.js": js("", `require("child_process").exec`),
  "namespace.mjs": js(`import * as child from "node:child_process";`, "child.exec"),
  "default.ts": js(`import kids from "child_process";`, "kids.exec"),
  "renamed.mts": js(`import { exec as run } from "child_process";`, "run"),
  "destructured.cjs": js(`const { exec: go } = require("child_process");`, "go"),
  "promisified.js": js(`const { promisify } = require("util");\nconst { exec } = require("child_process");\nconst run = promisify(exec);`, "run"),
  "alias.py": py("import subprocess as sp", "sp.run", "'ping ' + request.args['h'], shell=True"),
  "from_import.py": py("from os import system", "system"),
  "from_alias.py": py("from os import popen as p", "p"),
};
const SAFE: Record<string, string> = {
  "own_module.js": js(`const { run } = require("./run");`, "run"),
  "list_args.py": py("import subprocess as sp", "sp.run", "['ping', request.args['h']]"),
  "other_module.py": py("from mylib import launch", "launch"),
};

describe("engine: import aliases", () => {
  it("finds the sink behind every import form, and nothing in look-alikes", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "zd-imports-"));
    for (const [name, body] of Object.entries({ ...FOUND, ...SAFE })) fs.writeFileSync(path.join(dir, name), body);
    const { hits, scanned } = await allRuleHits(dir);
    assert.equal(scanned.size, Object.keys(FOUND).length + Object.keys(SAFE).length);
    const flagged = [...new Set(hits.filter((h) => h.cwe === "CWE-78").map((h) => h.filePath))].sort();
    assert.deepEqual(flagged, Object.keys(FOUND).sort());
  });
});

describe("engine: findings do not depend on declaration order", () => {
  it("reports request input read in a helper, wherever the helper is declared", async () => {
    const q = `function q(v) { return db.query("SELECT 1 WHERE a = " + v); }`;
    const load = `function load(req) { return q(req.query.id); }`;
    const route = `app.get("/a", (req, res) => { res.json(load(req)); });`;
    for (const order of [[q, load, route], [q, route, load], [route, load, q], [load, q, route]]) {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), "zd-order-"));
      fs.writeFileSync(path.join(dir, "a.js"), order.join("\n"));
      const { hits } = await allRuleHits(dir);
      assert.ok(hits.some((h) => h.cwe === "CWE-89" && h.score >= 85), order.join("\n"));
    }
  });
});
