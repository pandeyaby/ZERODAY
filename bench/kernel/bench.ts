/**
 * Can Antares find the file a Linux kernel security fix changed? 24 published, fixed CVEs (manifest.json).
 *
 *   npm run bench:kernel -- gpu        everything: files, baselines, Antares on your RunPod account, report
 *   npm run bench:kernel -- baselines  files and the baselines that need no GPU
 *   npm run bench:kernel -- antares    Antares on an endpoint that is already up
 *   npm run bench:kernel -- report     results.json → docs/kernel-benchmark.md
 *
 * The input is the code before the fix: the files directly in the fixed file's folder. The fix is never fetched.
 * Two questions per CVE: `cwe` (weakness type only) and `described` (plus the fix commit's subject line).
 */

import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createInterface } from "node:readline/promises";
import { connectAntares, sweepAntares } from "../../src/locate/antares-sweep";
import { type Case, render, type Results, type Run, wordRank } from "./score";

const DIR = __dirname;
const ROOT = path.resolve(DIR, "../..");
const WORK = path.join(process.env.ZERODAY_CACHE_DIR ?? path.join(os.homedir(), ".cache", "zeroday"), "bench-kernel");
const RESULTS = path.join(DIR, "results.json");
const ARMS = ["cwe", "described"] as const;
const SAMPLES = 3;
const PARALLEL = 6;
let stopped = false;
const cases = (JSON.parse(fs.readFileSync(path.join(DIR, "manifest.json"), "utf8")) as { entries: Case[] }).entries;

/** Numbered, not named after the CVE: the folder's name is in the model's prompt. */
const treeOf = (c: Case) => path.join(WORK, "trees", `case-${String(cases.indexOf(c) + 1).padStart(2, "0")}`);
const files = (c: Case) => fs.readdirSync(path.join(treeOf(c), c.scope)).filter((f) => /\.[ch]$/.test(f)).sort().map((f) => `${c.scope}/${f}`);

/** One commit's files of one folder from the GitHub mirror of the kernel. Git checks every object's hash. */
function fetchTrees(): void {
  const repo = path.join(WORK, "linux.git");
  const git = (...a: string[]) => {
    const r = spawnSync("git", a, { cwd: repo, encoding: "buffer", maxBuffer: 1 << 28, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } });
    if (r.status !== 0) throw new Error(`git ${a[0]}: ${r.stderr.toString().trim().slice(0, 300)}`);
    return r.stdout;
  };
  if (!fs.existsSync(repo)) {
    fs.mkdirSync(repo, { recursive: true });
    git("init", "-q", "--bare");
    git("remote", "add", "origin", "https://github.com/torvalds/linux.git");
    git("config", "remote.origin.promisor", "true");
    git("config", "remote.origin.partialclonefilter", "tree:0");
  }
  for (const c of cases) {
    const out = treeOf(c);
    if (fs.existsSync(path.join(out, c.file))) continue;
    git("fetch", "-q", "--depth=1", "--filter=tree:0", "origin", c.parentCommit);
    const names = git("ls-tree", `${c.parentCommit}:${c.scope}`).toString().split("\n").filter((l) => /^100/.test(l)).map((l) => l.split("\t")[1]!);
    const tar = git("archive", "--format=tar", c.parentCommit, "--", ...names.map((n) => `${c.scope}/${n}`));
    const part = `${out}.part`; // renamed when complete, so an interrupted download is not reused
    for (const d of [out, part]) fs.rmSync(d, { recursive: true, force: true });
    fs.mkdirSync(part, { recursive: true });
    const untar = spawnSync("tar", ["-xf", "-", "-C", part], { input: tar });
    if (untar.status !== 0) throw new Error(`tar: ${untar.stderr}`);
    fs.renameSync(part, out);
    console.log(`${path.basename(out)}  ${c.cve}  ${c.scope}: ${files(c).length} C files`);
  }
}

function baselines() {
  return cases.map((c) => {
    const all = files(c);
    if (!all.includes(c.file)) throw new Error(`${c.cve}: ${c.file} is missing`);
    const size = (f: string) => fs.statSync(path.join(treeOf(c), f)).size;
    return { cve: c.cve, files: all.length, words: wordRank(c.description, all, (f) => fs.readFileSync(path.join(treeOf(c), f), "utf8")).slice(0, 5), largest: [...all].sort((a, b) => size(b) - size(a) || a.localeCompare(b)).slice(0, 5) };
  });
}

const runFile = (c: Case, arm: string, n: number) => path.join(WORK, "runs", `${c.cve}-${arm}-${n}.json`);

/** One Antares review, in a process of its own so that several run at once. */
async function one(cve: string, arm: string, n: number): Promise<void> {
  const c = cases.find((x) => x.cve === cve)!;
  const antares = await connectAntares({});
  const outputDir = fs.mkdtempSync(path.join(os.tmpdir(), "zd-kernel-"));
  try {
    const t0 = Date.now();
    const r = sweepAntares(antares, {
      tree: treeOf(c), repo: treeOf(c), outputDir, cwes: [c.cwe], timeoutMs: 10 * 60_000,
      ...(arm === "described" ? { query: `Advisory description: ${c.description}` } : {}),
    });
    const ranked = [...new Set(r.files.sort((a, b) => a.rank - b.rank).map((f) => f.filePath))];
    const run: Run = { cve, arm, sample: n, files: ranked, seconds: Math.round((Date.now() - t0) / 1000), toolCalls: r.toolCalls, unfinished: r.unfinished.length > 0 || r.incomplete !== null };
    fs.mkdirSync(path.dirname(runFile(c, arm, n)), { recursive: true });
    fs.writeFileSync(runFile(c, arm, n), JSON.stringify(run));
  } finally {
    fs.rmSync(outputDir, { recursive: true, force: true });
  }
}

async function antares(): Promise<void> {
  const { model } = await connectAntares({}); // fails here, once, when nothing is up
  const jobs = Array.from({ length: SAMPLES }, (_, n) => cases.flatMap((c) => ARMS.map((arm) => ({ c, arm, n })))).flat();
  const todo = jobs.filter((j) => !fs.existsSync(runFile(j.c, j.arm, j.n)));
  let done = jobs.length - todo.length, failedInARow = 0;
  console.log(`${todo.length} reviews to do, ${done} already done`);
  await Promise.all(Array.from({ length: PARALLEL }, async () => {
    for (let j = todo.shift(); j && !stopped; j = todo.shift()) {
      const { c, arm, n } = j;
      const error = await new Promise<string>((res) => {
        const p = spawn(process.execPath, [...process.execArgv, __filename, "one", c.cve, arm, String(n)], { cwd: process.cwd(), stdio: ["ignore", "ignore", "pipe"] });
        let err = "";
        p.stderr.on("data", (d) => (err += d));
        p.on("close", (code) => res(code === 0 ? "" : err.trim().slice(-200) || `exit ${code}`));
      });
      if (error) {
        if (stopped) return;
        console.log(`FAILED ${c.cve} ${arm} ${n + 1}: ${error}`);
        if (++failedInARow >= 8) todo.length = 0; // the GPU is gone or misconfigured: stop paying for errors
        continue;
      }
      failedInARow = 0;
      const r = JSON.parse(fs.readFileSync(runFile(c, arm, n), "utf8")) as Run;
      const at = r.files.indexOf(c.file) + 1;
      console.log(`${String(++done).padStart(3)}/${jobs.length}  ${c.cve} ${arm.padEnd(9)} ${at ? `found at rank ${at}` : r.unfinished ? "unfinished" : "missed"}  ${r.seconds}s`);
    }
  }));
  write(model);
}

function write(model: string): void {
  const runs = cases.flatMap((c) => ARMS.flatMap((arm) => Array.from({ length: SAMPLES }, (_, n) => runFile(c, arm, n)))).filter((f) => fs.existsSync(f)).map((f) => JSON.parse(fs.readFileSync(f, "utf8")) as Run);
  fs.writeFileSync(RESULTS, JSON.stringify({ schema: "zeroday.kernel-bench.results/v2", date: new Date().toISOString().slice(0, 10), model, samples: SAMPLES, baselines: baselines(), runs }, null, 1) + "\n");
  console.log(`${runs.length} of ${cases.length * ARMS.length * SAMPLES} reviews in ${path.relative(process.cwd(), RESULTS)}`);
}

async function gpu(): Promise<void> {
  const cli = (...a: string[]) => spawnSync(process.execPath, [...process.execArgv, path.join(ROOT, "cli/index.ts"), "antares", ...a], { stdio: "inherit" }).status ?? 1;
  for (const k of ["RUNPOD_API_KEY", "HF_TOKEN"]) if (!process.env[k]?.trim()) throw new Error(`Set ${k} in this terminal first.`);
  fetchTrees();
  baselines();
  console.log("\nNext: a GPU on YOUR RunPod account, usually $0.50 to $1.10 an hour, for about 20 to 40 minutes.");
  console.log("It is deleted at the end. If this is interrupted, RunPod stops it after 60 minutes.");
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const yes = (await rl.question("Start it? [y/N] ")).trim().toLowerCase() === "y";
  rl.close();
  if (!yes) return console.log("Stopped. Nothing was created.");
  process.on("SIGINT", () => (stopped = true)); // Ctrl+C ends the reviews; the GPU is still deleted below
  try {
    if (cli("up", "--yes", "--max-minutes", "60") !== 0) throw new Error("Antares did not start; see above.");
    await antares();
  } finally {
    cli("down");
  }
  console.log(`\nDone. Send this file: ${RESULTS}`);
}

async function main(): Promise<void> {
  const [cmd, ...a] = process.argv.slice(2);
  if (cmd === "one") return one(a[0]!, a[1]!, Number(a[2]));
  if (cmd === "gpu") return gpu();
  if (cmd === "baselines" || cmd === "antares") fetchTrees();
  if (cmd === "baselines") {
    const old = fs.existsSync(RESULTS) ? (JSON.parse(fs.readFileSync(RESULTS, "utf8")) as Results) : { date: "", model: null, samples: SAMPLES, runs: [] };
    return fs.writeFileSync(RESULTS, JSON.stringify({ ...old, baselines: baselines() }, null, 1) + "\n");
  }
  if (cmd === "antares") return antares();
  if (cmd === "report") return fs.writeFileSync(path.join(ROOT, "docs/kernel-benchmark.md"), render(cases, JSON.parse(fs.readFileSync(RESULTS, "utf8")), fs.readFileSync(path.join(DIR, "reading.md"), "utf8").trim()));
  console.log("npm run bench:kernel -- gpu | baselines | antares | report");
}

main().catch((e: Error) => {
  console.error(e.message);
  process.exitCode = 1;
});
