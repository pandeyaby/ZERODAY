# Docs index

| Doc | Purpose |
|-----|---------|
| [demo.md](./demo.md) | 3-minute demo script — CLI, Desk, pull request; offline setup and likely questions |
| [connect.md](./connect.md) | Check every commit and pull request — git hook, GitHub, GitLab, VS Code, any CI |
| [github-action.md](./github-action.md) | Use the Action from any repository — PR gate, baseline, advisory workflow |
| [benchmark.md](./benchmark.md) | Measured accuracy (OWASP Benchmark Java / Python, corpus) and how to reproduce |
| [guard-benchmark.md](./guard-benchmark.md) | `guard` on 150 real vulnerabilities and 1,130 ordinary commits, next to Semgrep CE |
| [kernel-benchmark.md](./kernel-benchmark.md) | Antares-1B on 24 Linux kernel CVEs, next to random, largest-file and text-search guesses |
| [stability.md](./stability.md) | Stable commands, output files and exit codes |
| [desk-security.md](./desk-security.md) | Desk web UI security model, remote-access token, 1.0 review findings |
| [trust.md](./trust.md) | Trust & reproducibility (Prove doors, DIPTYCH, live Antares in depth) — moved out of the README |
| [defense-factory.md](./defense-factory.md) | Localization & Evidence Defense Factory north star |
| [gpu-claims.md](./gpu-claims.md) | Honest GPU-claim pack — proven vs deferred + dated **live GPU** Secure A40 re-proof (2026-09-19; no invented AUROC / File-F1 / latency SLAs; keyless CI separate) |
| [runpod-antares.md](./runpod-antares.md) | Recommended remote CUDA path (RunPod + vLLM) |
| [remote-antares-vllm.md](./remote-antares-vllm.md) | Host-agnostic remote completions contract |
| [paths.md](./paths.md) | Every locate door · Desk chain · live install · Action · cheat sheet (deep README spill) |
| [howto.md](./howto.md) | Person + org usage + playground |
| [org-ops-runbook.md](./org-ops-runbook.md) | Org forever path — Action + keyless vs live + spend gates (customer source stays private) |
| [cassette-runbook.md](./cassette-runbook.md) | `record --redact` → `locate --recording` (GPU-free regression) |
| [architecture.md](./architecture.md) | Locate desk → SARIF/cassette → DIPTYCH paired probes ([figure](./images/zeroday-diptych-architecture.png)) |
| [paired-probes.md](./paired-probes.md) | DIPTYCH paired probes (diptych_schema 0.2) — FREEZEDRY…VARSCALE; CI: paired-probe + gate_axis_mutate; **stranger trust loop** (`npm run trust-loop` / mvp → from-sarif → sample grade); [`reports/diptych-sample-grade.md`](./reports/diptych-sample-grade.md) |
| [ci-trust.md](./ci-trust.md) | Stranger one-pager — README Actions badge → `ZERODAY locate` / `paired-probe`; what green proves / does not (≠ vuln proof · ≠ live Antares F1 · DIPTYCH grades separately) |
| [stranger-verify.md](./stranger-verify.md) | Prove-doors — `npm run stranger:verify` / `doors` (keyless trust-loop + Door B citation from gpu-claims; no GPU spend) · reusable `uses: …/stranger-verify.yml@main` · clone-free [Codespaces](https://codespaces.new/pandeyaby/ZERODAY) Door A |
| [design-partner-day1.md](./design-partner-day1.md) | Design-partner Day-1 water-flow — clone → mvp → trust-loop → stranger:verify → optional Door B cite (no invented metrics / no GPU spend) |
| [diptych-onepager.md](./diptych-onepager.md) | Canonical DIPTYCH ONEPAGER mirror (enums + per-op table) · [DIPTYCH](https://github.com/pandeyaby/DIPTYCH) |
| [design-partner-trust.md](./design-partner-trust.md) | Trust pack — public OSS; customer source private; honest dry-run |
| [agent-operator.md](./agent-operator.md) | Keyless coding-agent handoff |
| [exporters.md](./exporters.md) | Customer ingest paths |
| [vendor-packs/README.md](./vendor-packs/README.md) | Desk-by-desk operator packs |
| [evidence.md](./evidence.md) | Evidence vault |
| [classify.md](./classify.md) | Fixture classifier + Desk E evidence |
| [craft.md](./craft.md) | Desk D defensive skill/plugin craft |
| [local-brain.md](./local-brain.md) | Keyless K4 — any local `/v1/completions` host (Ollama/vLLM/LM Studio) |
| [antares-350m-ollama.md](./antares-350m-ollama.md) | Optional Antares-350M via Ollama (import yourself; no F1 claim; no auto-download) |
| [antares.md](./antares.md) | Optional local Antares |
| [sandbox.md](./sandbox.md) | Live Docker network=none |
| [cli-api.md](./cli-api.md) | CLI reference |
| [reports/README.md](./reports/README.md) | Desk B inventory · Desk A packet · Desk C harden · Desk E classify · Desk D craft samples |
| [getting-started.md](./getting-started.md) | Quick start (aligns with root README skim path) |
| [first-time-users.md](./first-time-users.md) | Three-step stranger checklist |
| [SUPPORT.md](../SUPPORT.md) | How to get help (docs · Issues · SECURITY.md; no SLA; not Cisco support) |
| [SCOPE_AND_AUTHORIZATION.md](../SCOPE_AND_AUTHORIZATION.md) | Defensive scope |

Local UI: `npm run play` → http://localhost:3333/play (Desk · Prove doors · FAQ)
