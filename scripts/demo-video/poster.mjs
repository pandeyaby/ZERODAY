// The README poster: the GPU scene of the finished video, with a play button.
import { chromium } from "playwright";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
const OUT = process.env.OUT ?? path.join(path.dirname(new URL(import.meta.url).pathname), "..", "..", "zeroday-reports", "demo-video");
const video = path.join(OUT, "zeroday-demo.mp4"), still = path.join(OUT, "poster-src.png");
const seconds = Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", video], { encoding: "utf8" }));
execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-ss", process.argv[2] ?? "119.8", "-i", video, "-frames:v", "1", still]);
const img = fs.readFileSync(still).toString("base64");
const b = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
await p.setContent(`<html><body style="margin:0;width:1280px;height:720px;position:relative;font-family:Inter,system-ui,sans-serif;overflow:hidden;background:#0b0f14">
<img src="data:image/png;base64,${img}" style="position:absolute;left:0;top:0;width:1280px;height:720px">
<div style="position:absolute;left:0;right:0;bottom:0;height:92px;background:#05080c;border-top:1px solid #1f2b3a;color:#e6edf3;display:flex;align-items:center;gap:22px;padding:0 64px;box-sizing:border-box">
<div style="width:58px;height:58px;border-radius:50%;background:#3ddc97;position:relative;flex:none"><div style="position:absolute;left:22px;top:15px;border-top:14px solid transparent;border-bottom:14px solid transparent;border-left:21px solid #0b0f14"></div></div>
<div style="font-size:28px;font-weight:700">ZERODAY <span style="color:#3ddc97">+ Antares-1B</span></div><div style="font-size:20px;color:#9fb0c6">Watch a real review on a real GPU</div>
<div style="margin-left:auto;font-size:22px;font-weight:600;color:#3ddc97">${Math.floor(seconds / 60)}:${String(Math.round(seconds % 60)).padStart(2, "0")}</div></div></body></html>`);
await p.screenshot({ path: path.join(OUT, "zeroday-demo-poster.png") });
await b.close();
