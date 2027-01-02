// Draws the video from recording/ and the narration's timing, frame by frame → frames + zeroday-demo.mp4 + poster.
//   node render.mjs                 the whole video
//   node render.mjs --stills 3,40   single frames, to look at
import { chromium } from "playwright";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const DIR = path.dirname(new URL(import.meta.url).pathname);
const OUT = process.env.OUT ?? path.join(DIR, "..", "..", "zeroday-reports", "demo-video");
const FPS = 25, WORKERS = 4;
const rec = (f) => fs.readFileSync(path.join(DIR, "recording", f), "utf8");
const json = (f) => JSON.parse(rec(f));

// Results come from the benchmark's own data, not from this file.
const bench = JSON.parse(fs.readFileSync(path.join(DIR, "../../bench/guard/antares.json"), "utf8")).results.filter((r) => !r.error);
const truth = Object.fromEntries(JSON.parse(fs.readFileSync(path.join(DIR, "../../bench/guard/cases-fresh.json"), "utf8")).cases.map((c) => [c.id, c.groundTruth]));
const suggested = (r, k) => r.changes[k].antares.suggestions;

// Each scene lasts as long as its narration, plus a breath; the GPU scene at least as long as the recorded review.
const LEAD = 0.5, TAIL = 0.6;
let at = 0;
const review = json("review.json");
const scenes = JSON.parse(fs.readFileSync(path.join(OUT, "narration.json"), "utf8")).map((n) => {
  let s = LEAD;
  const sents = n.sents.map((x) => ({ text: x.text, at: (s += x.dur) - x.dur }));
  const scene = { id: n.id, start: at, sents };
  at += Math.max(LEAD + n.dur + TAIL, n.id === "gpu" ? review.seconds + 3 : 0);
  return scene;
});
const total = at + 0.6;
const DATA = {
  scenes, total, review,
  connect: rec("connect.txt").trimEnd().split("\n"), commit: rec("commit.txt").trimEnd().split("\n"),
  up: json("up.json"), down: json("down.json"), rules: json("rules.json"), antares: json("antares.json"), meta: { date: "2026-12-24" },
  bench: { cases: bench.length, right: bench.filter((r) => suggested(r, 0).some((s) => s.cwes.includes(r.cwe) && truth[r.id].includes(s.file))).length, ordinary: bench.filter((r) => suggested(r, 1).length > 0).length },
};
console.log("benchmark:", DATA.bench, "length:", total.toFixed(1), "s");

const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
const open = async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1.5 });
  page.on("pageerror", (e) => { throw e; });
  await page.addInitScript((d) => (window.DATA = d), DATA);
  await page.goto("file://" + path.join(DIR, "stage.html"));
  await page.evaluate(() => document.fonts.ready);
  return page;
};
const stills = process.argv.indexOf("--stills");
if (stills > 0) {
  const page = await open();
  for (const t of process.argv[stills + 1].split(",")) {
    const [id, dt] = t.split("+");
    const sec = dt ? scenes.find((s) => s.id === id).start + Number(dt) : Number(t);
    await page.evaluate((x) => window.frame(x), sec);
    const over = await page.evaluate(() => [...document.querySelectorAll("#stage *")].filter((e) => e.getBoundingClientRect().bottom > 629 || e.getBoundingClientRect().right > 1281).length);
    await page.screenshot({ path: path.join(OUT, `still-${t}.png`) });
    if (over) console.log(t, "elements outside the picture:", over);
  }
  await browser.close();
  process.exit(0);
}

const dir = path.join(OUT, "frames");
fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(dir, { recursive: true });
const n = Math.ceil(total * FPS), list = new Array(n);
await Promise.all(Array.from({ length: WORKERS }, async (_, w) => {
  const page = await open();
  const from = Math.floor((n * w) / WORKERS), to = Math.floor((n * (w + 1)) / WORKERS);
  let last = "";
  for (let i = from; i < to; i++) {
    if (await page.evaluate((t) => window.frame(t), i / FPS)) {
      last = path.join(dir, `${String(i).padStart(5, "0")}.jpg`);
      await page.screenshot({ path: last, type: "jpeg", quality: 95 });
    }
    list[i] = last;
  }
}));
await browser.close();
fs.writeFileSync(path.join(OUT, "frames.txt"), list.map((f) => `file '${f}'\nduration ${1 / FPS}`).join("\n") + "\n");

const voice = scenes.flatMap((s) => ["-i", path.join(OUT, `n_${s.id}.wav`)]);
const delay = scenes.map((s, i) => `[${i + 1}:a]adelay=${Math.round((s.start + LEAD) * 1000)}:all=1[a${i}]`).join(";");
const video = path.join(OUT, "zeroday-demo.mp4");
execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-f", "concat", "-safe", "0", "-i", path.join(OUT, "frames.txt"), ...voice,
  "-filter_complex", `${delay};${scenes.map((_, i) => `[a${i}]`).join("")}amix=inputs=${scenes.length}:normalize=0,loudnorm=I=-16:TP=-1.5:LRA=11,aresample=48000,apad[out]`,
  "-map", "0:v", "-map", "[out]", "-t", String(total), "-r", String(FPS), "-c:v", "libx264", "-crf", "20", "-preset", "medium", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", video]);
console.log(video);
