# Linux kernel benchmark

Does Antares-1B name the file a kernel security fix changed? 24 published, fixed CVEs.

```bash
npm run bench:kernel -- gpu      # files, baselines, 144 Antares reviews on your RunPod account (RUNPOD_API_KEY, HF_TOKEN)
npm run bench:kernel -- report   # → docs/kernel-benchmark.md
```

The first run downloads the 24 folders from the kernel's GitHub mirror (about 1 GB of cache, a few
minutes). Finished reviews are kept, so a run that was interrupted continues where it stopped.

| File | |
| --- | --- |
| `manifest.json` | The CVEs: weakness, subject line of the fix, commit before the fix, fixed file |
| `curate.ts`, `c-functions.ts` | How they were chosen, from public data only |
| `bench.ts`, `score.ts` | Running and scoring |
| `results.json`, `reading.md` | The measured runs, and what they show |

Two questions are asked, because the subject line gives much away: a plain text search for its words
finds the fixed file first in 71% of these CVEs, a random guess in 6%, always naming the largest file in 29%. So the runs that get **only the
weakness type** are the ones that show what the model can do. No exploit or trigger detail is included.
