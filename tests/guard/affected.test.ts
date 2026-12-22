/**
 * Limiting the scan to affected files must not change the answer. Random edits
 * to a linked multi-language project: same findings as a full scan, every time.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { affectedFiles } from "../../src/guard/affected.ts";
import { guard, type GuardResult } from "../../src/guard/index.ts";

/** Deterministic random numbers, so a failure can be repeated. */
function rng(seed: number): (n: number) => number {
  let s = seed;
  return (n) => {
    s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff;
    return (s >>> 8) % n;
  };
}

const N = 5;
type Make = (i: number, r: (n: number) => number) => [string, string];
/** Each file calls the next layer; each layer forwards, sinks, sanitizes or feeds request input at random. */
const MAKERS: Make[] = [
  (i, r) => {
    const to = r(N);
    const file = i === 0 ? "web/index.js" : `web/m${i}.${["js", "ts", "mts"][i % 3]}`;
    const spec = to === 0 ? ["./index", ".", "./"][r(3)] : `./m${to}`;
    const imp = r(2) ? `import { run as next } from "${spec}";` : `const { run: next } = require("${spec}");`;
    const arg = ["req.query.q", `"fixed"`, "Number(req.query.q)"][r(3)];
    const body = [`next(v)`, `require("child_process").exec("x " + v)`, `db.query("SELECT 1 WHERE a = " + v)`, `v`][r(4)];
    return [file, `${imp}\nexport function run(v) { return ${body}; }\napp.get("/${i}", (req, res) => { next(${arg}); });\n`];
  },
  (i, r) => {
    const to = r(N);
    const mod = to === 0 ? "" : `m${to}`;
    const imp = to === 0 ? "from . import run as go" : [`from .${mod} import run as go`, `from svc.${mod} import (\n    run as go,\n)`, `from svc import ${mod} as other\ngo = None`][r(3)]!;
    const call = imp.includes("as other") ? "other.run" : "go";
    const body = [`${call}(v)`, `os.system("x " + v)`, `subprocess.run(["x", v])`, "v"][r(4)];
    return [`svc/${i === 0 ? "__init__" : `m${i}`}.py`, `import os\nimport subprocess\nfrom flask import request\n${imp}\ndef run(v):\n    return ${body}\n@app.route("/${i}")\ndef h${i}():\n    ${call}(${["request.args['q']", "'fixed'"][r(2)]})\n`];
  },
  (i, r) => {
    const body = [`C${r(N)}.run(v)`, `Runtime.getRuntime().exec("x " + v)`, `System.out.println("ok")`][r(3)];
    return [`java/C${i}.java`, `import javax.servlet.http.*;\npublic class C${i} extends HttpServlet {\n  static void run(String v) throws Exception { ${body}; }\n  public void doGet(HttpServletRequest request, HttpServletResponse response) throws java.io.IOException {\n    try { C${r(N)}.run(${[`request.getParameter("q")`, `"fixed"`][r(2)]}); } catch (Exception e) { }\n  }\n}\n`];
  },
  (i, r) => {
    const body = [`Run${r(N)}(v)`, `exec.Command("sh", "-c", "x "+v).Run()`, `println("ok")`][r(3)];
    return [`goapp/p/f${i}.go`, `package p\nimport ("net/http"; "os/exec")\nfunc Run${i}(v string) { ${body} }\nfunc H${i}(w http.ResponseWriter, r *http.Request) { Run${r(N)}(${[`r.URL.Query().Get("q")`, `"fixed"`][r(2)]}) }\nvar _ = exec.Command\n`];
  },
];

const strip = (r: GuardResult) => ({ ok: r.ok, findings: r.findings, suppressed: r.suppressed, fixed: r.fixed, notChecked: r.notChecked });

describe("guard: affected files", () => {
  it("gives the same findings as a full scan on random changes", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "zd-affected-"));
    const git = (...a: string[]) => {
      const r = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...a], { cwd: dir, encoding: "utf8" });
      assert.equal(r.status, 0, r.stderr);
    };
    const put = ([file, body]: [string, string]) => {
      fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
      fs.writeFileSync(path.join(dir, file), body);
    };
    const r = rng(Number(process.env.ZERODAY_TEST_SEED) || 20261222);
    git("init", "-q");
    put(["go.mod", "module example.com/app\n"]);
    for (const make of MAKERS) for (let i = 0; i < N; i++) put(make(i, r));
    git("add", "-A");
    git("commit", "-qm", "base");
    let withFindings = 0;
    let elsewhere = 0;
    for (let round = 0; round < 60; round++) {
      const edited = new Set<string>();
      for (let k = 0; k <= r(3); k++) {
        const f = MAKERS[r(MAKERS.length)]!(r(N), r);
        edited.add(f[0]);
        if (r(8) === 0) fs.rmSync(path.join(dir, f[0]), { force: true });
        else put(f);
      }
      const [fast, full] = await Promise.all([guard({ repo: dir }), guard({ repo: dir, full: true })]);
      assert.deepEqual(strip(fast), strip(full), `round ${round}: ${[...edited].join(", ")}`);
      if (full.findings.length > 0) withFindings++;
      if (full.findings.some((f) => !edited.has(f.file))) elsewhere++;
      git("add", "-A");
      git("commit", "-qm", String(round), "--allow-empty");
    }
    // The test means nothing unless changes do cause findings, also in unedited files.
    assert.ok(withFindings > 20 && elsewhere > 5, `${withFindings} rounds with findings, ${elsewhere} in unedited files`);
  });

  it("leaves unrelated files out", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "zd-affected-set-"));
    const files = { "a.js": `require("./b");`, "b.js": `require("./c");`, "c.js": "", "d.js": `require("./c");`, "z.js": "" };
    for (const [f, body] of Object.entries(files)) fs.writeFileSync(path.join(dir, f), body);
    const of = (f: string) => [...affectedFiles([dir], [Object.keys(files)])([f])].sort();
    assert.deepEqual(of("b.js"), ["a.js", "b.js", "c.js"]);
    assert.deepEqual(of("z.js"), ["z.js"]);
  });
});
