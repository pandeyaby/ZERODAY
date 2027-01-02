#!/usr/bin/env python3
"""
What guessing would score on the advisory benchmark: a random source file, and the largest ones.
Tests, examples, documentation, vendored, built and generated files are left out of the guesses.

Usage: python3 bench/antares/baselines.py   → bench/antares/results/baselines.json (clones 35 commits, no GPU)
"""
import json, re, subprocess, tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HERE = Path(__file__).resolve().parent
SOURCE = re.compile(r"\.(js|mjs|cjs|jsx|ts|tsx|mts|cts|py|java|go|php|rb|cs|rs|kt|scala|c|cc|cpp|h|hpp|vue|svelte|ex|exs|lua|swift)$", re.I)
SKIP = re.compile(r"(^|/)(tests?|__tests__|spec|specs|testing|testdata|fixtures?|examples?|docs?|vendor|node_modules|dist|build|third_party|static|assets|public|generated)/|(_test\.go|\.test\.[jt]sx?|\.spec\.[jt]sx?|Test\.java|(^|/)test_[^/]+\.py|_test\.py|\.min\.js|\.pb\.go|\.d\.ts|\.gen\.)", re.I)


def one(case):
    with tempfile.TemporaryDirectory() as d:
        git = lambda *a: subprocess.run(["git", *a], cwd=d, capture_output=True, text=True, errors="replace", timeout=300, check=True).stdout
        git("init", "-q")
        git("fetch", "-q", "--depth=1", case["repo"] + ".git", case["vulnerableCommit"])
        files = []
        for line in git("ls-tree", "-r", "-l", "-z", "FETCH_HEAD").split("\0"):
            if line:
                meta, path = line.split("\t", 1)
                if SOURCE.search(path) and not SKIP.search(path) and meta.split()[3].isdigit():
                    files.append((-int(meta.split()[3]), path))
    return {"caseId": case["id"], "sourceFiles": len(files), "largest": [p for _, p in sorted(files)[:3]]}


if __name__ == "__main__":
    cases = [c for c in json.loads((HERE / "cases.json").read_text())["cases"] if not c.get("excluded")]
    with ThreadPoolExecutor(8) as ex:
        out = list(ex.map(one, cases))
    (HERE / "results/baselines.json").write_text(json.dumps({"schema": "zeroday.antares-bench.baselines/v1", "cases": out}, indent=1) + "\n")
    print(len(out), "cases")
