#!/usr/bin/env python3
"""
Records the Antares scenes of the demo video on a real GPU: starts Antares-1B on
your RunPod account, reviews real changes with the published CLI, deletes the GPU.

Usage: python3 scripts/demo-video/capture.py            (RUNPOD_API_KEY and HF_TOKEN set)
       python3 scripts/demo-video/capture.py --no-gpu   (rules only, to try the script)

Writes ~/zeroday-demo/recording.zip: the terminal text and how long each command
took. Your keys are not in it, and your home folder is shown as ~.
"""
import json, os, re, subprocess, sys, time, zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "bench/guard"))
import run as bench  # noqa: E402

VERSION = "1.2.1"
WORK = Path.home() / "zeroday-demo"
OUT = WORK / "recording"
GPU = "--no-gpu" not in sys.argv
# Chosen before recording. The first is the scene in the video; the others are spares,
# because the model may answer differently from the benchmark run.
CASES = ["GHSA-w89x-c962-c44g", "GHSA-qjx8-664m-686j", "GHSA-wvhv-qcqf-f3cx", "GHSA-jwrc-g2q2-pq5p"]
SECRETS = [v for v in (os.environ.get(k, "").strip() for k in ("RUNPOD_API_KEY", "HF_TOKEN", "HUGGING_FACE_HUB_TOKEN")) if v]


def clean(text):
    for s in SECRETS:
        text = text.replace(s, "<secret>")
    return text.replace(str(Path.home()), "~")


def record(name, args, shown):
    """Run the CLI, show its output live, keep the text and when each line came."""
    print(f"\n$ {shown}", flush=True)
    t0, lines = time.time(), []
    p = subprocess.Popen(["node", str(WORK / "node_modules/zeroday-cli/bin/zeroday.mjs"), *args], cwd=WORK, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL, text=True)
    for line in p.stdout:
        line = clean(line.rstrip("\n"))
        print(line, flush=True)
        lines.append([round(time.time() - t0, 1), line])
    p.wait()
    (OUT / f"{name}.json").write_text(json.dumps({"command": shown, "exit": p.returncode, "seconds": round(time.time() - t0, 1), "lines": lines}, indent=1))
    return p.returncode


def prepare(case):
    """The project with its security fix undone, and one ordinary commit of it."""
    name = case["repo"].split("/")[-1]
    d = WORK / name
    bench.fetch(d, case["repo"], case["fixCommit"], 40)
    undo = bench.git(d, "commit-tree", f"{case['vulnerableCommit']}^{{tree}}", "-p", case["fixCommit"], "-m", "undo fix").strip()
    bench.git(d, "checkout", "-q", "-f", undo)
    return name


def main():
    if GPU and len(SECRETS) < 2:
        sys.exit("Set RUNPOD_API_KEY and HF_TOKEN in this terminal first.")
    OUT.mkdir(parents=True, exist_ok=True)
    for f in OUT.glob("*.json"):
        f.unlink()
    print("Preparing the example projects (about a minute, no GPU yet) ...", flush=True)
    subprocess.run(["npm", "install", "--silent", "--no-audit", "--no-fund", "--prefix", str(WORK), f"zeroday-cli@{VERSION}"], check=True)
    cases = {c["id"]: c for c in json.loads((ROOT / "bench/guard/cases-fresh.json").read_text())["cases"]}
    names = {i: prepare(cases[i]) for i in CASES}
    for i, name in names.items():
        record(f"rules-{i}", ["guard", "--repo", name, "--since", "HEAD~1"], f"zeroday guard --repo {name} --since HEAD~1")
    if GPU:
        print("\nNext: a GPU on YOUR RunPod account, usually $0.50 to $1.10 an hour, for about 15 minutes.")
        print("It is deleted at the end. If this is interrupted, RunPod stops it after 30 minutes.")
        if input("Start it? [y/N] ").strip().lower() != "y":
            sys.exit("Stopped. Nothing was created.")
        try:
            if record("up", ["antares", "up", "--yes", "--max-minutes", "30"], "zeroday antares up"):
                sys.exit("Antares did not start; see above.")
            for i, name in names.items():
                record(f"antares-{i}", ["guard", "--repo", name, "--since", "HEAD~1", "--antares"], f"zeroday guard --repo {name} --since HEAD~1 --antares")
        finally:
            record("down", ["antares", "down"], "zeroday antares down")
    (OUT / "meta.json").write_text(json.dumps({"version": VERSION, "date": time.strftime("%Y-%m-%d"), "cases": {i: {"repo": n, "groundTruth": cases[i]["groundTruth"], "cwe": cases[i]["cwe"], "summary": cases[i]["summary"]} for i, n in names.items()}}, indent=1))
    target = WORK / "recording.zip"
    with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as z:
        for f in sorted(OUT.glob("*.json")):
            z.write(f, f.name)
    print(f"\nDone. Send this file: {target}")


main()
