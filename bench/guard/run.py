#!/usr/bin/env python3
"""
Does `zeroday guard` catch real vulnerabilities in a change, and how noisy is it?

Caught: a published advisory with one CWE and one fix commit. The fix is undone,
which gives a change that introduces a known, real vulnerability. A tool catches
it when it reports something new, of that CWE, in a file the fix modified.

Noise: ordinary commits of the same projects, just before the fix. Every new
finding there counts as an alert.

Semgrep CE runs with its default registry rules (p/default) on the same changes,
counted the same way: findings after the change that were not there before.

Protocol fixed before the first run: random sample (seed below), up to PER_CWE
advisories per CWE, one per project, fixes since 2023, 1-5 modified source files.

Two samples: cases.json (first run; its mistakes were studied and the rules
fixed) and, with --fresh, cases-fresh.json (other projects, drawn afterwards,
run once). Only the second is a fair measure of the current rules.

Usage: python3 bench/guard/run.py curate <dir with OSV zips>   → cases.json
       python3 bench/guard/run.py run <work dir> <semgrep binary> <p/default.yml> [workers]
       python3 bench/guard/run.py antares <work dir> [workers]        → antares.json (needs an endpoint)
       python3 bench/guard/run.py report                              → docs/guard-benchmark.md
"""
import collections, hashlib, json, os, random, re, shutil, subprocess, sys, zipfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
SEED, PER_CWE, COMMITS = 20261224, 12, 8
SET = "-fresh" if "--fresh" in sys.argv else ""
sys.argv = [a for a in sys.argv if a != "--fresh"]
RULES = ["CWE-89", "CWE-79", "CWE-22", "CWE-78", "CWE-94", "CWE-502", "CWE-918", "CWE-611", "CWE-798", "CWE-601"]
MODEL_ONLY = ["CWE-862", "CWE-287", "CWE-1333", "CWE-1321"]
EXT = {".js", ".mjs", ".cjs", ".jsx", ".ts", ".tsx", ".mts", ".cts", ".py", ".java", ".go"}
TEST = re.compile(r"(^|/)(tests?|__tests__|spec|specs|testing|testdata|fixtures?|examples?|docs?|benchmarks?)/|(_test\.go|\.test\.[jt]sx?|\.spec\.[jt]sx?|Test\.java|(^|/)test_[^/]+\.py|_test\.py)$")
FIX = re.compile(r"^https://github\.com/([^/]+)/([^/]+)/commit/([0-9a-f]{40})$")
ENV = {**os.environ, "GIT_TERMINAL_PROMPT": "0", "GIT_LFS_SKIP_SMUDGE": "1", **{f"GIT_{r}_{k}": v for r in ("AUTHOR", "COMMITTER") for k, v in (("NAME", "bench"), ("EMAIL", "bench@example.com"))}}


def git(d, *a, check=True, timeout=300):
    r = subprocess.run(["git", *a], cwd=d, capture_output=True, text=True, errors="replace", timeout=timeout, env=ENV)
    if check and r.returncode:
        raise RuntimeError(f"git {a[0]}: {r.stderr.strip()[:200]}")
    return r.stdout


def is_src(p):
    return Path(p).suffix in EXT and not TEST.search(p)


def fetch(d, repo, sha, depth):
    shutil.rmtree(d, ignore_errors=True)
    d.mkdir(parents=True)
    git(d, "init", "-q")
    git(d, "remote", "add", "origin", repo + ".git")
    git(d, "fetch", "-q", f"--depth={depth}", "--filter=blob:none", "origin", sha)


def inspect(c, tmp):
    d = tmp / c["id"]
    try:
        fetch(d, c["repo"], c["fixCommit"], 2)
        parents = git(d, "rev-list", "--parents", "-n", "1", c["fixCommit"]).split()
        if len(parents) != 2 or int(git(d, "show", "-s", "--format=%ct", c["fixCommit"])) < 1672531200:
            return None
        rows = [l.split("\t") for l in git(d, "diff-tree", "--no-commit-id", "--name-status", "-r", parents[1], c["fixCommit"]).splitlines()]
        truth = [r[1] for r in rows if r[0] == "M" and is_src(r[1])]
        tree = len(git(d, "ls-tree", "-r", "--name-only", parents[1]).splitlines())
        if not 1 <= len(truth) <= 5 or not 10 <= tree <= 5000:
            return None
        return {**c, "vulnerableCommit": parents[1], "groundTruth": truth, "treeFiles": tree}
    except Exception:
        return None
    finally:
        shutil.rmtree(d, ignore_errors=True)


def curate(src, used=()):
    pool = collections.defaultdict(list)
    for eco in ["npm", "PyPI", "Go", "Maven"]:
        with zipfile.ZipFile(Path(src) / f"{eco}.zip") as z:
            for n in sorted(z.namelist()):
                if not n.startswith("GHSA"):
                    continue
                r = json.loads(z.read(n))
                cwes = r.get("database_specific", {}).get("cwe_ids", [])
                fixes = [m for m in (FIX.match(x["url"]) for x in r.get("references", [])) if m]
                if r.get("withdrawn") or len(cwes) != 1 or cwes[0] not in RULES + MODEL_ONLY or len(fixes) != 1:
                    continue
                o, p, sha = fixes[0].groups()
                pool[cwes[0]].append({"id": r["id"], "cwe": cwes[0], "ecosystem": eco, "repo": f"https://github.com/{o}/{p}", "fixCommit": sha, "published": r["published"][:10], "summary": r.get("summary", "")[:140]})
    rnd, seen, cases, tmp = random.Random(SEED + len(used)), set(used), [], Path(sys.argv[2]) / "tmp"
    for cwe in RULES + MODEL_ONLY:
        order = pool[cwe][:]
        rnd.shuffle(order)
        got, i = [], 0
        while len(got) < PER_CWE and i < min(len(order), 150):
            batch = []
            while len(batch) < 8 and i < len(order):
                c = order[i]
                i += 1
                if c["repo"].lower() not in seen and c["repo"].lower() not in [b["repo"].lower() for b in batch]:
                    batch.append(c)
            with ThreadPoolExecutor(8) as ex:
                for c in ex.map(lambda c: inspect(c, tmp), batch):
                    if c and len(got) < PER_CWE:
                        got.append(c)
                        seen.add(c["repo"].lower())
        cases += got
        print(cwe, len(got), "of", len(pool[cwe]), flush=True)
    (HERE / f"cases{SET}.json").write_text(json.dumps({"schema": "zeroday.guard-bench.cases/v1", "seed": SEED + len(used), "perCwe": PER_CWE, "source": "OSV bulk export, GitHub-reviewed advisories", "cases": cases}, indent=1) + "\n")


def run_guard(d, base):
    r = subprocess.run(["node", str(ROOT / "dist/npm/bin/zeroday.mjs"), "guard", "--json", "--since", base, "--repo", str(d)], capture_output=True, text=True, timeout=300, env={k: v for k, v in ENV.items() if k != "GITHUB_ACTIONS"})
    if r.returncode not in (0, 1):
        raise RuntimeError("guard: " + r.stderr.strip()[:200])
    j = json.loads(r.stdout)
    return [{"cwe": f["cwe"], "file": f["file"], "line": f["line"], "blocking": f["blocking"], "title": f["title"], "note": f["note"]} for f in j["findings"]]


def run_semgrep(tree, binary, config):
    """One scan over all changes of a project: <n>/before and <n>/after hold the changed files."""
    out = tree.parent / "semgrep.json"
    subprocess.run([binary, "scan", "--config", config, "--metrics=off", "--disable-version-check", "--no-git-ignore", "--jobs=1", "--timeout=20", "--json", "-o", str(out), "."], cwd=tree, capture_output=True, timeout=1500, env={**ENV, "SEMGREP_ENABLE_VERSION_CHECK": "0"})
    seen = collections.defaultdict(lambda: {"before": collections.Counter(), "after": []})
    for f in json.loads(out.read_text())["results"]:
        n, side, file = f["path"].split("/", 2)
        meta = f["extra"].get("metadata", {})
        if meta.get("category") != "security":
            continue
        code = " ".join((tree / f["path"]).read_text(errors="replace").splitlines()[f["start"]["line"] - 1:f["end"]["line"]]).split()
        key = (f["check_id"], file, " ".join(code))
        cwes = meta.get("cwe", [])
        cwes = [m for c in ([cwes] if isinstance(cwes, str) else cwes) for m in re.findall(r"CWE-\d+", c)]
        if side == "before":
            seen[n]["before"][key] += 1
        else:
            seen[n]["after"].append((key, {"cwes": cwes, "file": file, "line": f["start"]["line"], "severity": f["extra"]["severity"], "rule": f["check_id"].split(".")[-1]}))
    res = {}
    for n, v in seen.items():
        left, new = v["before"].copy(), []
        for key, f in v["after"]:
            if left[key] > 0:
                left[key] -= 1
            else:
                new.append(f)
        res[n] = new
    return res


def public(res):
    """Findings in ordinary commits may be real and unreported: publish what kind, not where."""
    out = []
    for ch in res.get("changes", []):
        if ch["kind"] == "ordinary":
            ch = {"kind": "ordinary", "guard": [{"cwe": f["cwe"], "blocking": f["blocking"]} for f in ch["guard"]], "semgrep": [{"cwes": f["cwes"], "severity": f["severity"]} for f in ch["semgrep"]]}
        out.append(ch)
    return {**res, "changes": out} if out else res


def run_case(c, work, binary, config):
    done = work / "results" / f"{c['id']}.json"
    if done.exists():
        return json.loads(done.read_text())
    d, sg = work / c["id"] / "repo", work / c["id"] / "sg"
    try:
        fetch(d, c["repo"], c["fixCommit"], 40)
        # The advisory's fix, undone: parent = fixed tree, change = vulnerable tree.
        undo = git(d, "commit-tree", f"{c['vulnerableCommit']}^{{tree}}", "-p", c["fixCommit"], "-m", "undo fix").strip()
        shallow = set((d / ".git/shallow").read_text().split()) if (d / ".git/shallow").exists() else set()
        normal = []
        for line in git(d, "rev-list", "--first-parent", "--parents", c["vulnerableCommit"]).splitlines():
            sha, *parents = line.split()
            if sha in shallow or not parents:
                break
            files = git(d, "diff", "--name-only", parents[0], sha).splitlines()
            if any(is_src(f) for f in files) and len(files) <= 300:
                normal.append((sha, parents[0]))
            if len(normal) == COMMITS:
                break
        res = {"id": c["id"], "cwe": c["cwe"], "changes": []}
        for n, (sha, base) in enumerate([(undo, c["fixCommit"]), *normal]):
            git(d, "checkout", "-q", "-f", sha)
            git(d, "clean", "-qfdx")
            for f in git(d, "diff", "--name-only", "--no-renames", base, sha).splitlines():
                for side, at in (("before", base), ("after", sha)):
                    if Path(f).suffix not in EXT:
                        continue
                    b = subprocess.run(["git", "show", f"{at}:{f}"], cwd=d, capture_output=True, env=ENV)
                    if b.returncode == 0:
                        p = sg / str(n) / side / f
                        p.parent.mkdir(parents=True, exist_ok=True)
                        p.write_bytes(b.stdout)
            res["changes"].append({"kind": "vulnerable" if n == 0 else "ordinary", "commit": sha if n else None, "guard": run_guard(d, base)})
        sem = run_semgrep(sg, binary, config) if binary != "-" else {}
        for n, ch in enumerate(res["changes"]):
            ch["semgrep"] = sem.get(str(n), [])
    except Exception as e:
        res = {"id": c["id"], "cwe": c["cwe"], "error": f"{type(e).__name__}: {e}"[:300]}
    done.parent.mkdir(parents=True, exist_ok=True)
    done.write_text(json.dumps(res))
    shutil.rmtree(work / c["id"], ignore_errors=True)
    print(c["id"], c["cwe"], res.get("error") or f"{len(res['changes'])} changes", flush=True)
    return res


def run_antares(c, work):
    """The undone fix and one ordinary commit, each reviewed by `guard --antares` with its default CWEs."""
    done = work / "antares" / f"{c['id']}.json"
    if done.exists():
        return json.loads(done.read_text())
    d = work / ("a-" + c["id"])
    try:
        fetch(d, c["repo"], c["fixCommit"], 40)
        undo = git(d, "commit-tree", f"{c['vulnerableCommit']}^{{tree}}", "-p", c["fixCommit"], "-m", "undo fix").strip()
        changes = [("vulnerable", undo, c["fixCommit"])]
        for line in git(d, "rev-list", "--first-parent", "--parents", c["vulnerableCommit"]).splitlines():
            sha, *parents = line.split()
            if not parents:
                break
            files = git(d, "diff", "--name-only", parents[0], sha).splitlines()
            # About as many source files as the fix, so that neither side has more chances.
            if 1 <= sum(map(is_src, files)) <= 5:
                changes.append(("ordinary", sha, parents[0]))
                break
        res = {"id": c["id"], "cwe": c["cwe"], "changes": []}
        for kind, sha, base in changes:
            git(d, "checkout", "-q", "-f", sha)
            git(d, "clean", "-qfdx")
            r = subprocess.run(["node", str(ROOT / "dist/npm/bin/zeroday.mjs"), "guard", "--json", "--antares", "--since", base, "--repo", str(d)], capture_output=True, text=True, timeout=1800)
            j = json.loads(r.stdout)
            if "antares" not in j:
                raise RuntimeError("; ".join(n for n in j["notChecked"] if "Antares" in n)[:250] or "Antares gave no answer")
            res["changes"].append({"kind": kind, "antares": j["antares"]})
    except Exception as e:
        shutil.rmtree(d, ignore_errors=True)
        print(c["id"], "FAILED", e, flush=True)
        return {"id": c["id"], "cwe": c["cwe"], "error": str(e)[:300]}  # not saved: a later run tries again
    done.parent.mkdir(parents=True, exist_ok=True)
    done.write_text(json.dumps(res))
    shutil.rmtree(d, ignore_errors=True)
    print(c["id"], c["cwe"], [(x["kind"], [s["cwes"] for s in x["antares"]["suggestions"]], "unfinished: " + (", ".join(x["antares"]["unfinished"]) or "none"), x["antares"]["seconds"]) for x in res["changes"]], flush=True)
    return res


FAMILY = {"CWE-78": ["CWE-77", "CWE-88"], "CWE-94": ["CWE-95", "CWE-96", "CWE-1336"], "CWE-22": ["CWE-23", "CWE-36", "CWE-73", "CWE-35"], "CWE-79": ["CWE-80", "CWE-116"], "CWE-89": ["CWE-943", "CWE-564"],
          "CWE-862": ["CWE-863", "CWE-285", "CWE-306", "CWE-639", "CWE-284"], "CWE-287": ["CWE-306", "CWE-1390", "CWE-345", "CWE-347", "CWE-290"], "CWE-1333": ["CWE-400", "CWE-185", "CWE-730"], "CWE-1321": ["CWE-915"], "CWE-798": ["CWE-259", "CWE-321", "CWE-522"], "CWE-611": ["CWE-776", "CWE-827"]}


def same(cwe, others):
    return bool({cwe, *FAMILY.get(cwe, [])} & set(others))


def interval(values, seed=1):
    """95% bootstrap over projects."""
    r, n = random.Random(seed), len(values)
    means = sorted(sum(r.choice(values) for _ in range(n)) / n for _ in range(4000))
    return sum(values) / n, means[100], means[3899]


def pct(values):
    m, lo, hi = interval(values)
    return f"{m * 100:.0f}% <sub>{lo * 100:.0f}–{hi * 100:.0f}</sub>"


def summarize(which):
    cases = {c["id"]: c for c in json.loads((HERE / f"cases{which}.json").read_text())["cases"]}
    data = json.loads((HERE / f"results{which}.json").read_text())
    ok = [r for r in data["results"] if "error" not in r]
    tools = {
        "ZERODAY guard, blocking": lambda ch: [{"cwes": [f["cwe"]], "file": f.get("file")} for f in ch["guard"] if f["blocking"]],
        "ZERODAY guard, with warnings": lambda ch: [{"cwes": [f["cwe"]], "file": f.get("file")} for f in ch["guard"]],
        "Semgrep CE, severity ERROR": lambda ch: [f for f in ch["semgrep"] if f["severity"] == "ERROR"],
        "Semgrep CE, all": lambda ch: ch["semgrep"],
    }
    rows = {}
    for name, get in tools.items():
        caught, touched = {}, {}
        for r in ok:
            hits = [f for f in get(r["changes"][0]) if f["file"] in cases[r["id"]]["groundTruth"]]
            caught[r["id"]] = float(any(same(r["cwe"], f["cwes"]) for f in hits))
            touched[r["id"]] = float(bool(hits))
        ordinary = [(r["id"], len(get(ch))) for r in ok for ch in r["changes"][1:]]
        per_repo = collections.defaultdict(list)
        for i, n in ordinary:
            per_repo[i].append(n)
        rows[name] = {"caught": caught, "touched": touched, "ordinary": len(ordinary), "alerts": sum(n for _, n in ordinary), "commitsWithAlert": sum(n > 0 for _, n in ordinary), "perRepo": [sum(v) / len(v) for v in per_repo.values()], "shareRepo": [sum(x > 0 for x in v) / len(v) for v in per_repo.values()]}
    return cases, data, ok, rows


def table(which):
    cases, data, ok, rows = summarize(which)
    out = ["| | Real vulnerabilities caught | Ordinary commits with an alert | Alerts per 100 ordinary commits |", "| --- | --- | --- | --- |"]
    for name, r in rows.items():
        covered = [v for i, v in r["caught"].items() if cases[i]["cwe"] in RULES]
        out.append(f"| {name} | {pct(covered)} ({int(sum(covered))} of {len(covered)}) | {pct(r['shareRepo'])} | {100 * r['alerts'] / r['ordinary']:.1f} |")
    per = ["| Weakness | Cases | guard, blocking | guard, with warnings | Semgrep CE, all |", "| --- | --- | --- | --- | --- |"]
    for cwe in RULES + MODEL_ONLY:
        ids = [r["id"] for r in ok if r["cwe"] == cwe]
        if ids:
            n = [int(sum(rows[t]["caught"][i] for i in ids)) for t in ("ZERODAY guard, blocking", "ZERODAY guard, with warnings", "Semgrep CE, all")]
            per.append(f"| {cwe} | {len(ids)} | {n[0]} | {n[1]} | {n[2]} |")
    failed = [r["id"] for r in data["results"] if "error" in r]
    ordinary = rows["Semgrep CE, all"]["ordinary"]
    return "\n".join(out), "\n".join(per), len(ok), ordinary, failed


def strip_antares(results):
    """As in public(): for ordinary commits, what kind of suggestion there was, not where."""
    cases = {c["id"]: c for f in ("cases.json", "cases-fresh.json") for c in json.loads((HERE / f).read_text())["cases"]}
    for r in results:
        for ch in r.get("changes", []):
            if ch["kind"] == "ordinary":
                truth = cases[r["id"]]["groundTruth"]
                ch["antares"]["suggestions"] = [{"cwes": s["cwes"], "inFixedFile": s["file"] in truth} if "file" in s else s for s in ch["antares"]["suggestions"]]
    return results


def antares_table():
    cases = {c["id"]: c for c in json.loads((HERE / "cases-fresh.json").read_text())["cases"]}
    results = json.loads((HERE / "antares.json").read_text())["results"]
    ok = [r for r in results if "error" not in r]

    def named(r, k, where=lambda s: True):
        return float(any(r["cwe"] in s["cwes"] and where(s) for s in r["changes"][k]["antares"]["suggestions"]))
    truth = lambda r: (lambda s: s["file"] in cases[r["id"]]["groundTruth"])
    right = {r["id"]: named(r, 0, truth(r)) for r in ok}
    noise = {r["id"]: named(r, 1) for r in ok}
    some = [{r["id"]: float(bool(r["changes"][k]["antares"]["suggestions"])) for r in ok} for k in (0, 1)]
    row = lambda name, a, b: f"| {name} | {pct(list(a.values()))} ({int(sum(a.values()))} of {len(ok)}) | {pct(list(b.values()))} ({int(sum(b.values()))} of {len(ok)}) |"
    out = ["| | Vulnerable change | Ordinary change |", "| --- | --- | --- |", row("Named the right weakness, in a file the fix changed (ordinary: in any file)", right, noise), row("Suggested anything", *some)]
    per = ["| Weakness | Cases | Right weakness and file | Same weakness on the ordinary change | Rules, Semgrep |", "| --- | --- | --- | --- | --- |"]
    for cwe in MODEL_ONLY:
        ids = [r["id"] for r in ok if r["cwe"] == cwe]
        per.append(f"| {cwe} | {len(ids)} | {int(sum(right[i] for i in ids))} | {int(sum(noise[i] for i in ids))} | 0 |")
    return "\n".join(out) + "\n\n" + "\n".join(per)


def report():
    text = (HERE / "report.template.md").read_text().replace("{{ANTARES}}", antares_table())
    for which, tag in (("-fresh", "FRESH"), ("", "FIRST")):
        main, per, n, ordinary, failed = table(which)
        for key, value in {"MAIN": main, "PER_CWE": per, "CASES": str(n), "ORDINARY": f"{ordinary:,}", "FAILED": f" {len(failed)} more could not be run ({', '.join(failed)})." if failed else ""}.items():
            text = text.replace(f"{{{{{tag}_{key}}}}}", value)
    (ROOT / "docs/guard-benchmark.md").write_text(text)


if __name__ == "__main__":
    if sys.argv[1] == "curate":
        # The second sample shares no project with the first: rules changed after looking at the first.
        curate(sys.argv[2], sorted(c["repo"].lower() for c in json.loads((HERE / "cases.json").read_text())["cases"]) if SET else ())
    elif sys.argv[1] == "report":
        report()
    elif sys.argv[1] == "antares":
        work = Path(sys.argv[2]).resolve()
        cases = [c for c in json.loads((HERE / f"cases{SET}.json").read_text())["cases"] if c["cwe"] in MODEL_ONLY]
        with ThreadPoolExecutor(int(sys.argv[3]) if len(sys.argv) > 3 else 2) as ex:
            results = list(ex.map(lambda c: run_antares(c, work), cases))
        (HERE / "antares.json").write_text(json.dumps({"schema": "zeroday.guard-bench.antares/v1", "results": strip_antares(results)}, indent=1) + "\n")
        print(sum("error" not in r for r in results), "of", len(results), "cases reviewed")
    elif sys.argv[1] != "run":
        sys.exit(__doc__)
    else:
        cases = json.loads((HERE / f"cases{SET}.json").read_text())["cases"]
        with ThreadPoolExecutor(int(sys.argv[5]) if len(sys.argv) > 5 else 4) as ex:
            results = list(ex.map(lambda c: run_case(c, Path(sys.argv[2]).resolve(), sys.argv[3], sys.argv[4]), cases))
        (HERE / f"results{SET}.json").write_text(json.dumps({"schema": "zeroday.guard-bench.results/v1", "semgrepConfig": "p/default sha256:" + hashlib.sha256(Path(sys.argv[4]).read_bytes()).hexdigest(), "results": [public(r) for r in results]}, indent=1) + "\n")
