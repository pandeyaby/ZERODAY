# `zeroday guard` on real changes

Two questions decide whether a check on every commit is worth having: does it
catch real vulnerabilities, and does it leave ordinary work alone?

## Result

{{FRESH_CASES}} published vulnerabilities and {{FRESH_ORDINARY}} ordinary commits, each project used once.{{FRESH_FAILED}}

{{FRESH_MAIN}}

Percentages carry a 95% interval over projects. "Caught" counts the ten
weaknesses `guard` has rules for; the other four are in the table below.

{{READING}}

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
sample above shares no project with this one and was drawn after the fixes.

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
