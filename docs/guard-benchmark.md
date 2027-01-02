# `zeroday guard` on real changes

Two questions decide whether a check on every commit is worth having: does it
catch real vulnerabilities, and does it leave ordinary work alone?

## Result

150 published vulnerabilities and 1,130 ordinary commits, each project used once.

| | Real vulnerabilities caught | Ordinary commits with an alert | Alerts per 100 ordinary commits |
| --- | --- | --- | --- |
| ZERODAY guard, blocking | 2% <sub>0–5</sub> (2 of 102) | 1% <sub>0–2</sub> | 1.7 |
| ZERODAY guard, with warnings | 12% <sub>6–19</sub> (12 of 102) | 3% <sub>2–4</sub> | 7.9 |
| Semgrep CE, severity ERROR | 3% <sub>0–7</sub> (3 of 102) | 1% <sub>0–2</sub> | 0.6 |
| Semgrep CE, all | 8% <sub>3–13</sub> (8 of 102) | 4% <sub>3–6</sub> | 14.3 |

Percentages carry a 95% interval over projects. "Caught" counts the
weaknesses `guard` has rules for; the other four are in the table below. No
advisory for hard-coded credentials (CWE-798) was left for this sample.

**What this means**

- **`guard` finds a minority of real vulnerabilities: about one in eight.** It
  found 12, Semgrep CE 8, and 6 of those are the same. That gap is within the
  noise; this sample does not show that `guard` catches more.
- **It raises fewer alerts on ordinary work:** 89 against 162, on 28 commits
  against 44. That difference is small but measurable.
- **Blocking is rare, and here mostly wrong.** It stopped 2 of the 102 real
  vulnerabilities and 11 of the 1,130 ordinary commits. We read all 11: most are
  harmless, a few are patterns worth a look. A team that wants no false stops can
  run `guard` as a check that is not required, and read its comments.
- A clean `guard` result means "none of the patterns it knows". It does not
  replace review.

Two of the 11 came from plain mistakes: a masked token (`ghp_xxxx…`) read as a real
one, and an English sentence ("Update … from …") read as SQL. Both were fixed
after this run. **The numbers above are from before those fixes** and were not
measured again.

| Weakness | Cases | guard, blocking | guard, with warnings | Semgrep CE, all |
| --- | --- | --- | --- | --- |
| CWE-89 | 12 | 0 | 2 | 1 |
| CWE-79 | 12 | 1 | 2 | 0 |
| CWE-22 | 12 | 1 | 1 | 1 |
| CWE-78 | 12 | 0 | 1 | 1 |
| CWE-94 | 12 | 0 | 1 | 1 |
| CWE-502 | 12 | 0 | 3 | 4 |
| CWE-918 | 12 | 0 | 0 | 0 |
| CWE-611 | 6 | 0 | 2 | 0 |
| CWE-601 | 12 | 0 | 0 | 0 |
| CWE-862 | 12 | 0 | 0 | 0 |
| CWE-287 | 12 | 0 | 0 | 0 |
| CWE-1333 | 12 | 0 | 0 | 0 |
| CWE-1321 | 12 | 0 | 0 | 0 |

CWE-862, 287, 1333 and 1321 have no rules. That is what `guard --antares` is for.

## What Antares-1B adds

For the four weaknesses that have no rules, `guard --antares` reviewed 47 of the 48
vulnerable changes above and, from each same project, one ordinary commit of similar
size. (In the 48th the ordinary commit had only built files, which `guard` skips.)

| | Vulnerable change | Ordinary change |
| --- | --- | --- |
| Named the right weakness | 47% <sub>32–62</sub> (22 of 47) | 17% <sub>6–28</sub> (8 of 47) |
| Suggested anything | 64% <sub>49–77</sub> (30 of 47) | 34% <sub>21–49</sub> (16 of 47) |

| Weakness | Cases | Named on the vulnerable change | Named on the ordinary change | Rules, Semgrep |
| --- | --- | --- | --- | --- |
| CWE-862 | 11 | 4 | 2 | 0 |
| CWE-287 | 12 | 4 | 1 | 0 |
| CWE-1333 | 12 | 5 | 0 | 0 |
| CWE-1321 | 12 | 9 | 5 | 0 |

- **It finds what the rules and Semgrep CE cannot.** Both caught none of these 47.
  Antares named the right weakness in 22.
- **What is measured is the weakness, not the file.** `guard` shows suggestions for
  changed files only, and here those are the files of the undone fix. How well Antares
  finds the right file in a whole repository is measured in
  [`antares-benchmark.md`](./antares-benchmark.md).
- **It reacts to the vulnerability, not to any change.** In 15 projects it named the
  weakness on the vulnerable change only, in 1 on the ordinary change only.
- **It also speaks up on a third of ordinary changes**, so it suggests and never
  blocks. Not all of that is wrong: these commits come before the fix, and in 6 of the
  8 where it named the same weakness, it pointed at a file the later fix changed.
- **Not equally good everywhere.** For missing authorization the gap (4 against 2 of
  11) is too small to conclude anything.
- **1 in 10 reviews broke off** (37 of 376, one per weakness and change). `guard` lists
  them as not checked.

A review took 17 seconds in the median (13–53). One run on 2026-12-24, vLLM on an
NVIDIA L40S; the whole session, start-up included, cost $0.87. The model may answer
differently next time. After this run `guard` stopped listing two kinds of suggestion
that cannot be right (prototype pollution outside JavaScript, and test files); the
numbers are from before that.

## How it is measured

- **Caught.** A GitHub-reviewed advisory with one weakness and one fix commit,
  fixed since 2023. The fix is undone, which gives a change that introduces a
  known, real vulnerability. It counts as caught when the tool reports something
  new, of that kind of weakness, in a file the fix modified.
- **Noise.** Up to eight ordinary commits of the same project, just before the
  fix. Every new finding there counts as an alert. A few may be real problems; no
  one has checked them all, so this overstates noise for both tools.
- **Semgrep CE** 1.190.0 runs its default registry rules (`p/default`, security
  rules only) on the changed files before and after, counted the same way. It
  skips test folders by default. `guard` counts weak findings in tests without
  listing them, and those are not counted here either.
- The sample is random: up to 12 advisories per weakness, one per project, from
  npm, PyPI, Go and Maven. CWE-798 and CWE-611 have fewer that qualify.

**Limits.** Undoing a fix is not how vulnerabilities are usually written: many of
these are flaws in a library's own logic, with no request in sight. A clean result
from either tool says little. Semgrep's paid rules were not tested, and Semgrep CE
follows data within one function only.

## The first sample, which the rules were tuned on

`guard` 1.1.2 was measured on another 159 projects first. It blocked
12 of 1,196 ordinary commits. Reading each of those blocks led to the fixes in the
changelog, so these numbers are **not** a fair measure of the current rules. The
sample above shares no project with this one and was run after the fixes. The gap
between the two tables is the reason to have both: on projects nobody tuned for,
`guard` catches about half as much and blocks harmless commits as often as 1.1.2 did.

| | Real vulnerabilities caught | Ordinary commits with an alert | Alerts per 100 ordinary commits |
| --- | --- | --- | --- |
| ZERODAY guard, blocking | 5% <sub>1–9</sub> (5 of 111) | 0% <sub>0–0</sub> | 0.2 |
| ZERODAY guard, with warnings | 24% <sub>17–32</sub> (27 of 111) | 3% <sub>2–5</sub> | 4.9 |
| Semgrep CE, severity ERROR | 7% <sub>3–13</sub> (8 of 111) | 1% <sub>0–2</sub> | 0.9 |
| Semgrep CE, all | 12% <sub>6–18</sub> (13 of 111) | 4% <sub>2–5</sub> | 13.4 |

## Reproduce

```bash
node scripts/pack-cli.mjs --no-pack
python3 bench/guard/run.py run <work dir> <semgrep> <p/default.yml> --fresh
python3 bench/guard/run.py antares <work dir> --fresh    # after `zeroday antares up`
python3 bench/guard/run.py report
```

Cases: [`bench/guard/cases-fresh.json`](../bench/guard/cases-fresh.json). For
ordinary commits the results say which kind of finding there was, not where: some
could be real and unreported.
