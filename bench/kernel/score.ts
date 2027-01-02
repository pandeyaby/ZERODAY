/** Scores for the kernel benchmark: is the file the fix changed first, or in the first three? */

export interface Case {
  cve: string;
  cwe: string;
  description: string;
  parentCommit: string;
  file: string;
  functions: string[];
  scope: string;
}
export interface Run {
  cve: string;
  arm: string;
  sample: number;
  /** In the order Antares gave them. */
  files: string[];
  seconds: number;
  toolCalls: number | null;
  unfinished: boolean;
}
export interface Results {
  date: string;
  model: string | null;
  samples: number;
  baselines: Array<{ cve: string; files: number; words: string[]; largest: string[] }>;
  runs: Run[];
}

const STOP = new Set("the a an of in on to for and or when with from after during not is by via fix fixes fixed avoid prevent handle remove call use add check".split(" "));

/**
 * Plain text search for the description's words: files that contain the rarest of them come first.
 * What `grep` would do with the same sentence.
 */
export function wordRank(description: string, files: string[], read: (f: string) => string): string[] {
  const words = [...new Set(description.toLowerCase().match(/[a-z_][a-z0-9_]{2,}/g) ?? [])].filter((w) => !STOP.has(w));
  const text = files.map((f) => `${f}\n${read(f)}`.toLowerCase());
  const score = files.map(() => 0);
  for (const w of words) {
    const counts = text.map((t) => t.split(w).length - 1);
    const having = counts.filter(Boolean).length;
    if (having) counts.forEach((n, i) => (score[i]! += n ? Math.log(1 + files.length / having) * (1 + Math.log(n)) : 0));
  }
  return files.map((f, i) => [f, score[i]!] as const).filter(([, s]) => s > 0).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([f]) => f);
}

const mean = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0);

/** 95% bootstrap interval over CVEs. */
export function interval(v: number[]): [number, number, number] {
  let seed = 1;
  const rnd = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const m = Array.from({ length: 4000 }, () => mean(v.map(() => v[Math.floor(rnd() * v.length)]!))).sort((a, b) => a - b);
  return [mean(v), m[100]!, m[3899]!];
}

/** Per CVE: how often the fixed file was in the first k. A missing or unfinished review without it is a miss. */
export function hits(cases: Case[], r: Results, arm: string, k: number): number[] {
  return cases.map((c) => {
    const b = r.baselines.find((x) => x.cve === c.cve)!;
    if (arm === "chance") return Math.min(1, k / b.files);
    if (arm === "largest") return Number(b.largest.slice(0, k).includes(c.file));
    if (arm === "words") return Number(b.words.slice(0, k).includes(c.file));
    return r.runs.filter((x) => x.cve === c.cve && x.arm === arm && x.files.slice(0, k).includes(c.file)).length / r.samples;
  });
}

const pct = ([m, lo, hi]: [number, number, number]) => `${Math.round(m * 100)}% <sub>${Math.round(lo * 100)}–${Math.round(hi * 100)}</sub>`;
const n = (x: number) => String(Math.round(x * 100)).replace("-", "−");
const signed = ([m, lo, hi]: [number, number, number]) => `${m >= 0 ? "+" : "−"}${Math.abs(Math.round(m * 100))} points (95% ${n(lo)} to ${n(hi)})`;

export const ROWS: Array<[string, string]> = [
  ["chance", "Random guess"],
  ["largest", "Always the largest files"],
  ["cwe", "**Antares-1B**, told only the weakness type"],
  ["words", "Text search for the description's words"],
  ["described", "**Antares-1B**, told the description too"],
];

export function render(cases: Case[], r: Results, reading: string): string {
  const diff = (a: string, b: string, k: number) => {
    const x = hits(cases, r, a, k), y = hits(cases, r, b, k);
    return interval(x.map((v, i) => v - y[i]!));
  };
  const sizes = r.baselines.map((b) => b.files).sort((a, b) => a - b);
  const planned = cases.length * 2 * r.samples, unfinished = r.runs.filter((x) => x.unfinished).length;
  const secs = r.runs.map((x) => x.seconds).sort((a, b) => a - b);
  return `# Antares-1B on Linux kernel vulnerabilities

Given the folder a kernel security fix was made in, as it was before the fix, does
Antares name the file the fix changed?

| ${cases.length} CVEs, ${r.samples} runs each | Fixed file first | In the first three |
| --- | --- | --- |
${ROWS.map(([arm, name]) => `| ${name} | ${pct(interval(hits(cases, r, arm, 1)))} | ${pct(interval(hits(cases, r, arm, 3)))} |`).join("\n")}

Percentages carry a 95% interval over CVEs. Measured ${r.date}, \`${r.model}\`.

- Weakness type only, against a random guess: ${signed(diff("cwe", "chance", 1))} first, ${signed(diff("cwe", "chance", 3))} in three.
- Weakness type only, against the largest files: ${signed(diff("cwe", "largest", 1))} first, ${signed(diff("cwe", "largest", 3))} in three.
- With the description, against text search: ${signed(diff("described", "words", 1))} first, ${signed(diff("described", "words", 3))} in three.
- ${r.runs.length} of ${planned} reviews ran; ${unfinished} broke off. A review without an answer counts as a miss.
- Antares named ${mean(r.runs.map((x) => x.files.length)).toFixed(1)} files per review on average, so "in the first three" favors the baselines, which always name three.
- A review took ${secs[Math.floor(secs.length / 2)] ?? 0} seconds in the median.
- ZERODAY's rules have no model of these weaknesses in C and do not read it.

${reading}

## How it is measured

- **The CVEs** are published and fixed, from the kernel's own CVE list (2025 and 2026), every
  23rd one that qualifies: one C file changed, inside one or two functions, one per folder, fixed after
  2025-04-10 (the end of Antares-1B's training data). See [\`manifest.json\`](../bench/kernel/manifest.json).
- **The input** is the files directly in the fixed file's folder before the fix: ${sizes[0]} to ${sizes[sizes.length - 1]} C files, ${sizes[Math.floor(sizes.length / 2)]} in
  the median. The fix is never fetched, and the model does not see the CVE number.
- **Text search** ranks files by how many of the description's words they contain, rare words first. It shows
  how much the sentence alone gives away: in ${cases.filter((c) => c.functions.some((f) => c.description.includes(f.replace(/^_+/, "")))).length} of ${cases.length} it names the fixed function.
- **Largest files** is the other rival without a model: large files collect more bugs. We added it after seeing
  the results, because random guessing alone made Antares look better than it should.

**Limits.** The folder is given, so this is not a search through the whole kernel. Antares names files, not
functions, so functions are not scored. ${cases.length} cases allow only large differences to show.

| CVE | Weakness | C files | Text search | Type only | With description |
| --- | --- | --- | --- | --- | --- |
${cases.map((c) => {
    const b = r.baselines.find((x) => x.cve === c.cve)!;
    const found = (arm: string) => r.runs.filter((x) => x.cve === c.cve && x.arm === arm && x.files.slice(0, 3).includes(c.file)).length;
    return `| ${c.cve} | ${c.cwe} | ${b.files} | ${b.words.slice(0, 3).includes(c.file) ? "yes" : "no"} | ${found("cwe")} of ${r.samples} | ${found("described")} of ${r.samples} |`;
  }).join("\n")}

"Yes" and the counts mean: fixed file among the first three.

## Reproduce

\`\`\`bash
npm run bench:kernel -- gpu      # your RunPod account, about $0.50
npm run bench:kernel -- report
\`\`\`
`;
}
