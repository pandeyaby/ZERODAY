# `zeroday guard` on real changes

Two questions decide whether a check on every commit is worth having: does it
catch real vulnerabilities, and does it leave ordinary work alone?

## Result

{{FRESH_CASES}} published vulnerabilities and {{FRESH_ORDINARY}} ordinary commits, each project used once.{{FRESH_FAILED}}

{{FRESH_MAIN}}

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

{{FRESH_PER_CWE}}

CWE-862, 287, 1333 and 1321 have no rules. That is what `guard --antares` is for;
how much it adds to a change review is not measured yet.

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

`guard` 1.1.2 was measured on another {{FIRST_CASES}} projects first. It blocked
12 of 1,196 ordinary commits. Reading each of those blocks led to the fixes in the
changelog, so these numbers are **not** a fair measure of the current rules. The
sample above shares no project with this one and was run after the fixes. The gap
between the two tables is the reason to have both: on projects nobody tuned for,
`guard` catches about half as much and blocks harmless commits as often as 1.1.2 did.

{{FIRST_MAIN}}

## Reproduce

```bash
node scripts/pack-cli.mjs --no-pack
python3 bench/guard/run.py run <work dir> <semgrep> <p/default.yml> --fresh
python3 bench/guard/run.py report
```

Cases: [`bench/guard/cases-fresh.json`](../bench/guard/cases-fresh.json). For
ordinary commits the results say which kind of finding there was, not where: some
could be real and unreported.
