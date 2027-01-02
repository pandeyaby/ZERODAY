# Antares-1B on Linux kernel vulnerabilities

Given the folder a kernel security fix was made in, as it was before the fix, does
Antares name the file the fix changed?

| 24 CVEs, 3 runs each | Fixed file first | In the first three |
| --- | --- | --- |
| Random guess | 6% <sub>4–9</sub> | 18% <sub>11–27</sub> |
| Always the largest files | 29% <sub>13–50</sub> | 58% <sub>38–79</sub> |
| **Antares-1B**, told only the weakness type | 22% <sub>11–35</sub> | 32% <sub>18–46</sub> |
| Text search for the description's words | 71% <sub>54–88</sub> | 75% <sub>58–92</sub> |
| **Antares-1B**, told the description too | 53% <sub>39–67</sub> | 61% <sub>49–74</sub> |

Percentages carry a 95% interval over CVEs. Measured 2027-01-02, `fdtn-ai/antares-1b`.

- Weakness type only, against a random guess: +16 points (95% 4 to 29) first, +14 points (95% 0 to 29) in three.
- Weakness type only, against the largest files: −7 points (95% −29 to 15) first, −26 points (95% −43 to −10) in three.
- With the description, against text search: −18 points (95% −35 to −1) first, −14 points (95% −31 to 3) in three.
- 144 of 144 reviews ran; 8 broke off. A review without an answer counts as a miss.
- Antares named 1.8 files per review on average, so "in the first three" favors the baselines, which always name three.
- A review took 18 seconds in the median.
- ZERODAY's rules have no model of these weaknesses in C and do not read it.

**What this means**

- **Antares does find something in kernel code.** Told only the weakness type, it names the
  fixed file first about four times as often as a random guess, and that is more than chance.
- **It is not useful here yet.** Always naming the largest file does as well or better, and with the
  description a plain text search beats it. We do not suggest Antares-1B for finding
  kernel vulnerabilities.
- **The description helps it a lot**, so most of what it does with one is follow the words.
- **Answers change between runs.** With the weakness type only, it named the fixed file first in all
  three runs for one CVE, and never for 15 of 24.
- This says nothing about other languages. In applications, where it was asked about a change and not a
  whole folder, the result is better: [`guard-benchmark.md`](./guard-benchmark.md#what-antares-1b-adds).

## How it is measured

- **The CVEs** are published and fixed, from the kernel's own CVE list (2025 and 2026), every
  23rd one that qualifies: one C file changed, inside one or two functions, one per folder, fixed after
  2025-04-10 (the end of Antares-1B's training data). See [`manifest.json`](../bench/kernel/manifest.json).
- **The input** is the files directly in the fixed file's folder before the fix: 3 to 141 C files, 30 in
  the median. The fix is never fetched, and the model does not see the CVE number.
- **Text search** ranks files by how many of the description's words they contain, rare words first. It shows
  how much the sentence alone gives away: in 10 of 24 it names the fixed function.
- **Largest files** is the other rival without a model: large files collect more bugs. We added it after seeing
  the results, because random guessing alone made Antares look better than it should.

**Limits.** The folder is given, so this is not a search through the whole kernel. Antares names files, not
functions, so functions are not scored. 24 cases allow only large differences to show.

| CVE | Weakness | C files | Text search | Type only | With description |
| --- | --- | --- | --- | --- | --- |
| CVE-2025-37864 | CWE-617 | 40 | no | 2 of 3 | 1 of 3 |
| CVE-2025-37887 | CWE-908 | 9 | no | 0 of 3 | 0 of 3 |
| CVE-2025-37911 | CWE-125 | 32 | no | 2 of 3 | 2 of 3 |
| CVE-2025-37958 | CWE-476 | 141 | yes | 0 of 3 | 3 of 3 |
| CVE-2025-38101 | CWE-787 | 75 | yes | 2 of 3 | 3 of 3 |
| CVE-2025-38124 | CWE-401 | 109 | yes | 0 of 3 | 2 of 3 |
| CVE-2025-38147 | CWE-476 | 15 | yes | 1 of 3 | 0 of 3 |
| CVE-2025-38541 | CWE-476 | 14 | no | 0 of 3 | 2 of 3 |
| CVE-2025-38613 | CWE-908 | 3 | yes | 2 of 3 | 2 of 3 |
| CVE-2025-38659 | CWE-476 | 45 | no | 0 of 3 | 0 of 3 |
| CVE-2025-38682 | CWE-415 | 15 | yes | 0 of 3 | 2 of 3 |
| CVE-2025-39709 | CWE-476 | 34 | no | 0 of 3 | 2 of 3 |
| CVE-2025-39756 | CWE-401 | 73 | yes | 0 of 3 | 2 of 3 |
| CVE-2025-39803 | CWE-617 | 15 | yes | 2 of 3 | 3 of 3 |
| CVE-2025-39849 | CWE-787 | 32 | yes | 0 of 3 | 1 of 3 |
| CVE-2025-39873 | CWE-416 | 10 | yes | 0 of 3 | 2 of 3 |
| CVE-2025-39943 | CWE-125 | 44 | yes | 0 of 3 | 3 of 3 |
| CVE-2025-71086 | CWE-129 | 10 | yes | 2 of 3 | 3 of 3 |
| CVE-2026-22976 | CWE-476 | 81 | yes | 0 of 3 | 2 of 3 |
| CVE-2026-23022 | CWE-401 | 30 | yes | 3 of 3 | 1 of 3 |
| CVE-2026-23137 | CWE-401 | 23 | yes | 1 of 3 | 3 of 3 |
| CVE-2026-23160 | CWE-401 | 19 | yes | 2 of 3 | 2 of 3 |
| CVE-2026-23206 | CWE-476 | 30 | yes | 1 of 3 | 1 of 3 |
| CVE-2026-23298 | CWE-835 | 8 | yes | 3 of 3 | 2 of 3 |

"Yes" and the counts mean: fixed file among the first three.

## Reproduce

```bash
npm run bench:kernel -- gpu      # your RunPod account, about $0.50
npm run bench:kernel -- report
```
