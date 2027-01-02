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
