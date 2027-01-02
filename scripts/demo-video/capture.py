#!/usr/bin/env python3
"""
Records the Antares scenes of the demo video on a real GPU: starts Antares-1B on
your RunPod account, reviews real changes with the published CLI, deletes the GPU.

Usage: python3 scripts/demo-video/capture.py            (RUNPOD_API_KEY and HF_TOKEN set)
       python3 scripts/demo-video/capture.py --no-gpu   (rules only, to try the script)

Writes ~/zeroday-demo/recording.zip: the terminal text and how long each command
took, what nvidia-smi and vLLM report on the GPU during each review, and the steps
Antares took (the searches and files it read in these public projects). Your keys
are not in it, and your home folder is shown as ~.
"""
import json, os, subprocess, sys, threading, time, urllib.request, zipfile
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


def on_gpu(command, timeout=20):
    """Run a command inside the pod (Runpod's exec API); its output, or None."""
    try:
        pod = json.loads((WORK / ".zeroday/antares-pod.json").read_text())["podId"]
        req = urllib.request.Request(
            f"https://api.runpod.io/v2/pods/{pod}/exec",
            data=json.dumps({"command": ["sh", "-c", command], "timeoutSeconds": timeout}).encode(),
            headers={"Authorization": f"Bearer {os.environ['RUNPOD_API_KEY'].strip()}", "Content-Type": "application/json", "User-Agent": "zeroday-demo"},
        )
        with urllib.request.urlopen(req, timeout=timeout + 20) as res:
            return clean(json.load(res)["stdout"])
    except Exception as e:  # evidence is extra: never lose the review because of it
        print(f"  (GPU reading failed: {clean(str(e))[:120]})", flush=True)
        return None


SMI = "nvidia-smi --query-gpu=name,utilization.gpu,memory.used,memory.total,power.draw,temperature.gpu --format=csv,noheader,nounits"
METRICS = "python3 -c \"import urllib.request as u;print(u.urlopen('http://127.0.0.1:8000/metrics').read().decode())\" | grep -E '^vllm:(prompt_tokens_total|generation_tokens_total|num_requests_running|request_success_total)'"


class Watch:
    """While a review runs: nvidia-smi twice a second, vLLM's token counters before and after, Antares' own trace."""

    def __init__(self, name):
        self.name, self.samples, self.stop = name, [], threading.Event()
        self.traces = Path(os.environ.get("ANTARES_DATA_DIR") or Path.home() / ".local/share/antares-cli") / "traces"

    def loop(self):
        while not self.stop.is_set():
            out = on_gpu(f"for i in 1 2 3 4 5 6; do date +%s.%N | tr '\\n' ' '; {SMI}; sleep 0.5; done")
            if out is None:
                return
            self.samples += out.splitlines()

    def __enter__(self):
        self.before, self.old = on_gpu(METRICS), set(self.traces.glob("*.jsonl"))
        self.thread = threading.Thread(target=self.loop, daemon=True)
        self.thread.start()
        self.t0 = time.time()

    def __exit__(self, *_):
        t1 = time.time()
        self.stop.set()
        self.thread.join(timeout=45)
        (OUT / f"gpu-{self.name}.json").write_text(json.dumps({"start": self.t0, "end": t1, "nvidiaSmi": self.samples, "metricsBefore": self.before, "metricsAfter": on_gpu(METRICS)}, indent=1))
        steps = [json.loads(line) for f in sorted(set(self.traces.glob("*.jsonl")) - self.old) for line in clean(f.read_text()).splitlines()]
        (OUT / f"trace-{self.name}.json").write_text(json.dumps(steps, indent=1))
        busy = [int(x.split(",")[1]) for x in self.samples if x.count(",") == 5 and x.split(",")[1].strip().isdigit()]
        print(f"  GPU: {len(busy)} readings, peak {max(busy, default=0)}% busy. Antares: {sum(x.get('phase') == 'tool_call' for x in steps)} steps recorded.", flush=True)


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
            (OUT / "nvidia-smi.json").write_text(json.dumps({"text": on_gpu("nvidia-smi")}))
            for i, name in names.items():
                with Watch(i):
                    record(f"antares-{i}", ["guard", "--repo", name, "--since", "HEAD~1", "--antares"], f"zeroday guard --repo {name} --since HEAD~1 --antares")
        finally:
            record("down", ["antares", "down"], "zeroday antares down")
    (OUT / "meta.json").write_text(json.dumps({"version": VERSION, "date": time.strftime("%Y-%m-%d"), "cases": {i: {"repo": n, "groundTruth": cases[i]["groundTruth"], "cwe": cases[i]["cwe"], "summary": cases[i]["summary"]} for i, n in names.items()}}, indent=1))
    target = WORK / "recording.zip"
    with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as z:
        for f in sorted(OUT.glob("*.json")):
            z.write(f, f.name)
    print(f"\nDone. Send this file: {target}")


if __name__ == "__main__":
    main()
