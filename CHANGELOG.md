# Changelog

All notable changes to ZERODAY. The stable surface is defined in
[`docs/stability.md`](./docs/stability.md).

## Unreleased

## 1.2.2

Documentation and benchmarks only; the tool is the same as 1.2.1. The README on npm
now carries the corrected Antares claims.

### Changed
- **New demo video**: `guard`, then Antares-1B reviewing a real change on a GPU, with
  the commands it runs and the measured GPU load. The narration uses a voice model
  licensed for commercial use.

### Docs
- **Simple baselines for the Antares benchmarks.** Always naming the largest source file
  scores 14% on the 35 advisories (Antares 26%, not a measurable difference) and does as
  well as Antares on the four weakness types without rules. The README says so now.
- **New: 24 Linux kernel CVEs** ([`docs/kernel-benchmark.md`](./docs/kernel-benchmark.md)). Told only
  the weakness type, Antares names the fixed file first in 22% of runs: better than chance
  (6%), not better than the largest file (29%).
- **Corrected a claim about `guard --antares`:** Antares named the right weakness in
  22 of 47 real vulnerabilities. We had written "the right weakness and file", but
  `guard` shows suggestions for changed files only, and in that test those are the
  files of the fix, so the file part proved nothing. The count is unchanged.

## 1.2.1

Everything in 1.2.0, which was released as a Docker image only, plus one fix. npm
goes from 1.1.2 to 1.2.1.

### Fixed
- **Request input is recognized under any parameter name** in JavaScript,
  TypeScript and Go handlers: `app.get("/", (q, r) => …)` and
  `func h(w http.ResponseWriter, rq *http.Request)`. Before, only the usual names
  (`req`, `request`, `ctx`, `r`, `c`) were, and anything else was a warning at most.

### Changed
- npm releases use trusted publishing: GitHub Actions proves its identity to npm,
  and there is no publish token to leak or expire.

## 1.2.0

Docker image only; on npm, use 1.2.1.

**Upgrade if you use `antares up`.** Runpod switched off the API it relied on, so it
fails in every earlier version. This release also adds Antares as a second reviewer
of a change, and publishes how well `guard` does on real changes.

### Added
- **`zeroday guard --antares`**: Antares-1B as a second reviewer of a change. It
  reads the changed files and what they are linked to, and suggests what to
  review for weaknesses the rules have no model of: missing authorization, broken
  authentication, ReDoS and prototype pollution. It never blocks, and the result
  says so when it did not run. `--antares-cwe` picks other weaknesses. On 47 real
  vulnerabilities where the rules and Semgrep CE found none, it named the right
  weakness in 22 (47%); it also suggested something on 34% of ordinary changes.
- **`guard` measured on real changes**, next to Semgrep CE:
  [`docs/guard-benchmark.md`](./docs/guard-benchmark.md). On 150 projects the rules
  were not tuned on, it catches 12% of real vulnerabilities (Semgrep CE: 8%, within
  the noise) with about half as many alerts on ordinary commits (7.9 against 14.3
  per 100).
- Request input of Django class views, FastAPI and Flask handler parameters,
  Tornado, Hono, h3, Next.js route handlers, chi and Go 1.22 path values, and
  redirect or request URLs passed by keyword in Python.

### Changed
- **`guard` lists fewer weak findings.** Medium-confidence findings in test and
  vendored files are counted in the summary; `--strict` lists them.
- **`guard` and `scan` need far less time and memory on large repositories.**
  Hugging Face Transformers (2,700 files): 4.7 GB before, 0.7 GB now. Vitess
  (3,600 files): did not finish in five minutes before.

### Fixed
- **`scan` with Antares says when its review broke off for some weaknesses.** The
  Antares CLI reports that per weakness, where ZERODAY did not look, so it read as
  nothing found.
- **False high-confidence findings**, which blocked harmless commits: request
  input in the path or query of a URL whose host the application chose (now a
  warning, or nothing when escaped), `.Get()` of a Go store or cache read as an
  HTTP request, a function passed to `setTimeout` read as a string of code, a
  value just compared equal to an allowed one, made-up requests in tests,
  text that mentions a private key marker without a key, masked tokens
  (`ghp_xxxx…`), and English sentences read as SQL in PHP, Ruby and C#.
- **`antares up` works again.** Runpod switched off the API it used (v1) in late
  2026, so every earlier version fails with `fetch failed`. It now uses v2.
- **The GPU stops at `--max-minutes` even if your computer is asleep or offline.**
  Runpod's own timer does it. Before, only a process on your computer did.
- **`antares up`: a connection lost while the GPU was being created could leave it
  running with nothing to delete it.** It now looks for that pod and deletes it, or
  names it for you to check, and says why the connection failed.
- `LICENSE` holds the plain Apache-2.0 text, so tools recognize it. The copyright
  line moved to `NOTICE`.

## 1.1.2

Security release for the Desk web UI. **Upgrade if you run the Docker image**, in
particular if its port is reachable from a network. Until then publish it with
`-p 127.0.0.1:3000:3000`. The CLI and scan results are unchanged.

### Security
- **The Desk no longer trusts `Host: localhost`.** With the Docker image's port
  published on a network interface (`-p 3000:3000`), anyone who could reach it
  and sent that header could read reports and start scans without a token.
  Affects every version with the Docker image; `-p 127.0.0.1:3000:3000`, as
  documented, was not reachable from the network.

### Fixed
- **Opening the Desk with `?token=…` failed with HTTP 500**, so a Desk protected
  by `ZERODAY_UI_TOKEN` could not be opened in a browser as documented.

### Changed
- **The Docker image always asks for a token** and prints a link that contains
  one. Set `ZERODAY_UI_TOKEN` to choose it. `npm run play` and `npm start` work
  as before, without a token, on `127.0.0.1`; with `-H <other address>` they now
  use a token too. `next start` run directly needs `ZERODAY_UI_TOKEN`.

## 1.1.1

Supply-chain release: a smaller install with pinned dependencies, and a CI and
release pipeline built from pinned parts. Scan results are unchanged.

### Fixed
- **`zeroday doctor` failed for everyone who installed from npm.** It looked for
  a clone's npm scripts and TypeScript files. Installed, it now checks Node, the
  language parsers, git and the bundled fixtures.

### Security
- **Every GitHub Action used by the workflows and by the published
  `zeroday-locate-gate` Action is pinned to a commit**, so a moved tag cannot
  change what runs in CI, in a release or in your pipeline.
- **`zeroday-cli` is published compiled, with two pinned dependencies.** It used
  to compile its TypeScript at every start through `tsx`, and accepted the newest
  matching `tsx`, `esbuild` and `commander`: a bad release of one would have
  reached users at once. Now only `commander` and `web-tree-sitter` remain, at
  the exact versions tested, and neither has dependencies. npm, npx, yarn and
  pnpm all install the same code, no package runs a script on install, the
  install is half the size and the CLI starts about 3× faster.
- Workflow tokens are read-only except in the two jobs that publish results, and
  are no longer left in the checkout.
- New daily and per-change dependency audit; releases stop on a known high or
  critical advisory. Dependabot proposes updates.
- Updated development and transitive packages with known advisories
  (`cross-spawn`, `semver`, `minimatch`). `npm audit` reports none.

## 1.1.0

Check every commit and pull request with one setup command, and three fixes for
vulnerabilities the rules missed or under-rated.

### Added
- **`zeroday guard`** checks a change (staged files, uncommitted work or a pull
  request) for vulnerabilities it introduces, for all 10 CWEs in one run. It
  compares the code before and after, so existing findings never block and there
  is no baseline to maintain. Offline, no keys.
- **`zeroday connect`** wires `guard` into a repository: git hook, GitHub
  workflow (read-only, works for forks), GitLab merge request job, VS Code task.
  It never overwrites a file it did not write. Guide:
  [`docs/connect.md`](./docs/connect.md). Both are experimental for now.

### Fixed
- **Vulnerabilities behind import aliases were missed.** The rules matched calls
  by their written name, so `require("child_process").exec(…)`,
  `import { exec as run }`, `promisify(exec)`, `import subprocess as sp` and
  `from os import system` reported nothing. Imports are now resolved. Results on
  the OWASP and in-repo benchmarks are unchanged.
- **Confidence no longer depends on declaration order.** Request input read in a
  helper declared after its caller was reported as "built at runtime" (medium)
  instead of "request input reaches this call" (high).
- **`.mts` and `.cts` files were never scanned**, without a notice.

## 1.0.1

Security and correctness release from a pre-launch audit. **Upgrade from
1.0.0**, in particular if you run the Desk web UI or the Docker image
(Next.js advisory), scan repositories you do not fully trust (symbolic links),
or scan repositories with more than 5,000 source files (silent partial scan).

### Security
- **Next.js 15.5.25 → 15.5.29** (Desk web UI and Docker image). 15.5.25 has
  critical advisories, including remote code execution in the image optimizer.
  The Desk does not use the optimizer: it is now switched off and its route is
  behind the same host / token guard as every other page.
- **Snapshots no longer follow symbolic links out of the repository.** A link
  such as `notes -> ~/.ssh/id_rsa` in a scanned repo used to be copied into the
  snapshot, where it could appear in reports or be sent to a remote Antares
  endpoint. Links to files inside the repository still work.
- **`--changed-since` refuses values git would read as an option**
  (`--output=<file>` could overwrite a file).
- **An API key from the environment stays with its endpoint.** When
  `ANTARES_ENDPOINT` (or `LOCATE_BASE_URL` / `ZERODAY_ANTARES_BASE_URL`) is set,
  `ZERODAY_ENDPOINT_API_KEY` / `ANTARES_API_KEY` is sent only to that host, not
  to another URL typed into a probe. `ZERODAY_ANTARES_API_KEY` (documented in
  `.env.example`) is now read too.
- **`factory run --defend`** runs the scanned repo's own test script without
  the operator's tokens and keys in its environment.
- `docker-compose.yml` publishes the Desk on `127.0.0.1` only; unused API-key
  variables are no longer passed into the container. `.dockerignore` keeps local
  reports and caches out of images.

### Fixed
- **No silent "clean" on very large repositories.** The rules stopped reading
  after 5,000 source files and still printed `Findings : 0`. The limit is now
  50,000 (`ZERODAY_RULES_MAX_FILES`), files are read in a stable order, and a
  run that hits the limit, skips oversized files or fills the snapshot says
  `Coverage : PARTIAL` in the terminal, `report.md`, the PR comment and
  `report.json` (`summary.truncated`, `summary.skippedFiles`). `scan` reports
  partial rules coverage too (it used to drop those warnings).
- **`upload-sarif` outside CI** sent the branch as `refs/heads/--abbrev-ref HEAD`.

### Changed
- **`scan` is about 6× faster on the rules pass**: one walk and one syntax-tree
  pass for all 10 CWEs instead of one per CWE (33 s → 5 s on this repository;
  identical results).
- Removed the unused native dependency `better-sqlite3` (and the compiler
  toolchain it needed in the Docker build), a dead module, and stale ignore
  entries. Lint is clean (0 warnings).

## 1.0.0

First stable release. From here the stable surface in
[`docs/stability.md`](./docs/stability.md) (`locate`, `scan`, `antares up` /
`down` / `status`, `verify`, `operate`, `doctor`, `mvp`, the `report.json`
schema and exit codes) has breaking changes only in a new major version. npm
`latest` and Docker `:latest` move to 1.0.0.

No code changes since 1.0.0-rc.2. That candidate was checked on a real RunPod
pod: the pod refuses requests without its API key (HTTP 401), and `scan` runs
Antares through it. Action examples in the docs are pinned to `@v1.0.0`.

## 1.0.0-rc.2

Second release candidate for 1.0: fixes from a blinded end-to-end validation
(five independent reviewers). Published to npm under `next` and as a GitHub
pre-release; `latest` stays on 0.12.0 until 1.0.0.

### Security
- **`antares up` pods require an API key.** vLLM on the pod starts with a
  random per-pod `--api-key`; ZERODAY's health checks and discovery send it, and
  the Antares CLI gets it as `ANTARES_API_KEY`. Before, anyone who guessed the
  pod's public proxy URL could use the GPU for the pod's lifetime. The key lives
  only in `.zeroday/antares-pod.json` (owner-only) and dies with the pod. For
  your own endpoint, export `ZERODAY_ENDPOINT_API_KEY` (or `ANTARES_API_KEY`).
- **`verify` checks `evidence/manifest.sha256`.** An edited `manifest.json`
  (for example, an artifact removed from it) now fails verification instead of
  passing because every remaining hash still matched.

### Changed
- **The GitHub Action defaults to `mode: rules` on your checkout (`repo: .`).**
  The old default, `fixture`, posted the bundled recorded demo on your PR when
  `mode:` was left out. `mode: fixture` still runs the demo. Docs list every
  input, including `sarif-category`, `recording` and the soft-fail behaviour of
  `upload-sarif`.
- **Advisory scans rank the advisory's own findings first.** Under
  `--cve` / `--ghsa`, code-rule hits that only share the CWE (an `eval` under a
  lodash CVE) rank after the dependency findings and say they are not linked
  to the package.
- **`--changed-since` reports untracked files separately** (`summary.changedSince.untrackedFiles`
  and "N of them untracked" in the warning). They still count as changed.
- An unresolved CVE / GHSA now suggests `--map-cwe` (keeps the advisory)
  rather than `--cwe`.
- Evidence manifests list each artifact once (`report.sarif` was listed twice).
- `docs/verify-release.md`: exact cosign certificate identity per tag,
  pre-release channels (`@next`, no Docker `:latest`), Linux x64 SBOM scope.
  `docs/stability.md`: the 1.0 promise.

### Benchmark
- **Ground truth corrected.** Three cases counted files that the fix *added*,
  which do not exist in the vulnerable snapshot: one case
  (GHSA-w6w4-rjh9-9r58) could not be solved at all and is now excluded; two
  had recall capped at 50% and drop the added file. `curate.py` keeps only
  modified files from now on. The report re-scores every run from its
  recorded ranked list. 35 cases.
- **Statistics fixed.** The bootstrap used a 31-bit LCG whose multiply lost
  precision in JavaScript doubles; it is now mulberry32 with 10,000
  resamples. Medians are true medians. File F1 has a 95% interval. A new
  *Paired differences* section compares arms per case instead of reading
  overlapping intervals.
- **Claims match the data.** Antares beats the rules measurably only where
  the rules cannot look (+22 points top-3 on the 4 model-only CWEs); overall
  and on rules-covered CWEs the difference is within the noise. File F1 0.242
  (95% CI 0.15–0.34) is consistent with, not above, the model card's 0.209.
  "Both lists" now reports true union recall and says it means up to 6 files;
  the replayed merge row is labelled as a replay; "% of cases" → "% of runs";
  the curation's lean towards rules-covered languages and CWEs is disclosed.

### Fixed
- **No more silent "clean" results for code the rules cannot read.** PHP, Ruby
  and C# files were skipped for 7 of the 10 CWEs without a word, so a PHP repo
  scanned for CWE-78 printed `Findings : 0` with exit 0. Now the CLI prints
  `Coverage : PARTIAL — N PHP file(s) NOT checked for CWE-78`, `report.md` and
  the PR comment say "Partly scanned", and `report.json` carries
  `summary.notScannedFiles`.
- **PHP, Ruby and C# line patterns that actually match the classic cases.**
  CWE-89: SQL built with PHP interpolation (`"… '$id'"`) or `.` concatenation
  with a variable, Ruby `#{…}`, C# `$"…{…}"`. CWE-79: request superglobals
  echoed or concatenated into HTML; Rails `raw` / `html_safe`. CWE-22: PHP
  `include` / file reads of request input or a variable path. DVWA's SQL
  injection, reflected XSS and file-inclusion pages are now found (they
  returned 0 findings before).
- **`zeroday verify --from zeroday-reports/mvp`** (the README's own command)
  failed: `npm run mvp` writes two runs under that folder. `verify` now checks
  every run folder one level down when the folder has no manifest of its own.
- **`scan --endpoint <url>`**: when Antares cannot be used at a named endpoint
  (remote without `--remote-inference`, unhealthy, no CLI), `scan` now fails
  with exit 2 instead of falling back to rules only with exit 0. Nothing was
  ever sent to a refused endpoint.
- **`--samples`** outside 1–5 is an error instead of silently becoming 2.

### Changed
- **The recorded demo is labelled as one.** `--fixture` output was labelled
  `fixture/antares-1b-recorded` under an "Antares localization" heading; its
  ranked files and notes are hand-written sample data. It is now
  `fixture/recorded-demo`, headed "recorded demo", described as "not produced
  by Antares", and no longer carries an exploit-likelihood rating.
- **Wording:** the Desk page description and `docs/overview.md` no longer say
  the tool is "for Cisco, Splunk, …" or "specialized for" those vendors; SARIF
  no longer emits a `foundry_lane` property.
- **`report.json` has `needs_human: true` at the top level** for every
  command (added to the schema).
- `scan` names why Antares was not used in one line and points to
  `zeroday antares doctor`.

## 1.0.0-rc.1

Release candidate for 1.0. From 1.0 the stable surface in
[`docs/stability.md`](./docs/stability.md) changes only in a new major version.
Published to npm under the `next` tag (`npm i zeroday-cli@next`) and as a
GitHub pre-release; `latest` stays on 0.12.0 until 1.0.0.

### Release
- Pre-release versions get no `:latest` Docker tag, the npm dist-tag `next`
  and a GitHub pre-release.

### Changed
- **Shorter `zeroday --help`.** Core commands come first, in reading order,
  then five everyday experimental ones (`plan`, `export`, `upload-sarif`,
  `draft-fix`, `play`). The 21 specialist commands (`factory`, `inventory`,
  `paired-probe`, `prove-doors`, `gpu-evidence`, `sweep`, …) are listed by
  the new `zeroday labs`; they run exactly as before.

## 0.12.0

### Changed
- **`scan` runs Antares once by default** (`--samples` default 2 → 1, same as
  `locate --live`). Over 3 live passes on the 36-advisory benchmark, merging
  two runs by vote was within the noise of one run (28% vs 25% hit@1) and
  lowered File F1 (0.190 vs 0.233), for twice the GPU time. `--samples 2`
  still merges runs when you want it.

### Benchmark
- **Three live runs per case** (RunPod A40, 108 new runs, no errors, ≈ $1.13):
  Antares-1B ranks the fixed file first in 25% of runs (95% CI 16–36), two
  runs merged in 28% (17–40), the rules in 14% (6–25). Merging is within the
  noise and lowers File F1 (0.190 vs 0.233); the first single pass (36%) was
  on the lucky side. README table and the report summary updated to match.
- **Error bars, File F1 and training-data overlap** in
  [`docs/antares-benchmark.md`](./docs/antares-benchmark.md): 95% intervals
  (bootstrap over cases) for Hit@1 / Hit@3; File F1 computed as on the
  Antares-1B model card (0.239 for a single run here at the time — 0.233 after the
  3-run repeat, 0.242 after the ground-truth correction in 1.0.0-rc.2 — and 0.209 on the card's VLoc
  Bench); fix-commit dates for all 36 cases (`npm run bench:antares:fixdates`)
  checked against the model's 2025-04-10 data cutoff. 35 of 36 fixes postdate
  it; the one that does not is named and a table leaves it out.

### Wording
- **No implied affiliations.** PR comments, `report.md`, exports, the CLI,
  the Desk and the docs no longer call findings "Foundry Detector-lane
  candidates" or list "sister pieces"; they say *candidates for human review*.
  The footer no longer says "Powered by … Antares" on runs that used no
  model: it names ZERODAY as an independent project (not affiliated with
  Cisco) and says live mode uses Antares. Patch drafts still credit Project
  CodeGuard guidance, without implying an approval.

### Stable surface (toward 1.0)
- **`report.json` has a published format:** every report now starts with
  `"schema": "zeroday.report/v1"`, described by
  [`docs/schemas/zeroday.report.v1.schema.json`](./docs/schemas/zeroday.report.v1.schema.json).
  Tests validate the reports of every mode (rules, CVE with dependency exposure,
  not scanned, recorded, baseline / changed-since, live Antares with
  `--samples` / `--context`, `scan`, `operate`) against it.
- **`scan` and `antares up` / `down` / `status` are stable**, as are
  `locate --live`, `--samples`, `--model` and `--remote-inference`
  ([`docs/stability.md`](./docs/stability.md)). `--context` and
  `antares doctor` stay experimental.

### Docs
- **Demo video in the repository** ([`docs/media/zeroday-demo.mp4`](./docs/media/zeroday-demo.mp4), 3:28),
  linked from the top of the README with the benchmark table. Built from the
  real 2026-09-28 recording session; the scripts that make it are in
  [`scripts/demo-video/`](./scripts/demo-video/). Not in the npm package.

## 0.11.0

### Supply chain
- **Signed releases with SBOMs** ([`docs/verify-release.md`](./docs/verify-release.md)).
  The Docker image is signed with cosign (keyless, GitHub OIDC → Sigstore),
  carries a GitHub build-provenance attestation, and has BuildKit's SPDX SBOM and
  SLSA provenance attached. The release also ships a CycloneDX SBOM of the CLI
  tarball's runtime dependencies and `SHA256SUMS`, both attested. No signing keys
  or new secrets.

### Docs
- **Live `--samples 2` benchmark row** in [`docs/antares-benchmark.md`](./docs/antares-benchmark.md):
  Antares-1B with two runs merged, run live on all 36 advisories (RunPod A40,
  2026-09-28), ranks the fixed file first in 36% of cases and in the top 3 in
  42% (single run: 25% / 32%; rules: 14% / 19%).

## 0.10.0

### Security
- **Desk web UI review** ([`docs/desk-security.md`](./docs/desk-security.md)). Fixed:
  a `cwd` field in `/api/desk`, `/api/live` and `/api/reports` request bodies
  replaced the path-sandbox root (scan any folder, write reports anywhere);
  cross-site `text/plain` POSTs were accepted (CSRF); any `Host` header was
  served (DNS rebinding) and `npm run dev` listened on all interfaces. The Desk
  now binds `127.0.0.1`, answers only for loopback hosts, requires same-origin
  JSON for state-changing calls, and can be shared only with
  `ZERODAY_UI_TOKEN` + `ZERODAY_UI_ALLOWED_HOSTS`. `/api/settings` stores known
  fields only; anti-framing headers added.

### Added
- **`zeroday antares up | down | status`:** Antares-1B on a RunPod Secure GPU
  in one command with your `RUNPOD_API_KEY` + `HF_TOKEN` (never saved) —
  confirms first, installs `cisco-antares-cli` if missing, waits until the
  model answers, saves the endpoint for `--live` / scan / the Desk, and a
  detached watchdog deletes the pod at `--max-minutes` (default 30).
- **`zeroday scan --repo <path>`:** scan for anything, no CWE — rules run all
  10 CWEs; with Antares available, `antares plan` picks the CWEs that fit the
  repository and `antares sweep` investigates them with the rules findings as
  context. One ranked list (both / Antares only / rules only), per-CWE table,
  SARIF, report.md, verifiable evidence.
- **Antares benchmark on real advisories** ([`docs/antares-benchmark.md`](./docs/antares-benchmark.md)):
  36 recent GitHub-reviewed advisories across 12 CWEs (4 the rules cannot
  model), vulnerable commit = fix parent, ground truth = fixed files; arms
  rules / Antares alone / Antares + ZERODAY context (`npm run bench:antares`).
- **Antares with no setup:** `locate --live` without `--endpoint` finds the
  Desk's saved endpoint (last good Antares first) or a local vLLM / Ollama /
  LM Studio serving an Antares model (loopback, `GET /v1/models` only), and the
  Desk's Live brain does the same when nothing is saved.
- **Hybrid Antares runs:** ZERODAY's static pass (dependency verdict,
  vulnerable functions, rules candidates) is passed to Antares via the official
  `antares query --query`; results mark files both flagged (`sources`,
  `summary.hybrid`), list rules candidates Antares did not confirm, and live
  CVE / GHSA runs now show the dependency verdict. Sending the static pass to
  Antares as context (`--context`) is opt-in: on the benchmark it did not help.
- **`--samples N`** runs Antares N times and merges files by vote
  (`summary.samples`); on the benchmark 2 runs lifted top-3 hits from 32% to 47%.
- CWE-502 / CWE-94 rules for ML model loading: `torch.load` without
  `weights_only=True`, `numpy.load(allow_pickle=True)`, joblib /
  `pandas.read_pickle`, Keras `load_model(safe_mode=False)`, Hugging Face
  `from_pretrained` / `pipeline` with `trust_remote_code=True`.
- Desk results show each finding's line, code excerpt and reason, and CVE / GHSA
  scans show the dependency verdict with the version to upgrade to.
- [`docs/demo.md`](./docs/demo.md): 3-minute demo script;
  `scripts/desk-ui-advisory-demo.mjs` rehearses the browser part.

### Changed
- Findings in tests, specs, fixtures and vendored / minified code rank after
  application code (still reported).
- `zeroday scan` merges 2 Antares sweeps by default (`--samples`).
- README rewritten for a first-time reader; trust / reproducibility material
  (Prove doors, DIPTYCH, live Antares in depth) moved to
  [`docs/trust.md`](./docs/trust.md). Desk labels in plain language
  (*Verify it yourself*, *Demo data*).

### Fixed
- PR comments and SARIF rule text said "Antares localization" for runs where no
  model was involved (rules / ingest / recording).
- Advisory matching no longer reports a fix commit's regression test
  (`test_…`) as the vulnerable function.

## 0.9.0

### Added
- **Advisory matching** — `locate --rules --cve / --ghsa` answers *"which files
  matter for this advisory?"*: public OSV advisory data (only the id is sent;
  cached; nothing fetched with `--offline`) → pinned versions from lockfiles
  (npm / yarn / pnpm, requirements / Poetry / Pipfile / uv, go.mod incl. the Go
  toolchain, Maven incl. `${properties}` / Gradle) → verdict *affected /
  possibly affected / not affected / not used* with the version to upgrade to →
  calls to the vulnerable functions (from OSV Go symbols, the fix commit, or the
  advisory text) ranked above imports and the lockfile line. CLI **Exposure**
  block, `report.md` *Dependency exposure* table, `summary.advisoryMatch`.
- **Cross-file tracking** — request input passed to a function imported from
  another file is followed into it (JS/TS relative imports, Python module
  imports, Go packages, Java classes); the finding lands in the right file and
  names the origin (*Request input from routes/users.js line 2 …*).
- **Baseline and diff mode** — stable finding fingerprints; `--baseline
  <report.json>` marks findings new / unchanged (SARIF `baselineState`) and
  `--fail-on-findings` then counts only new ones; `--changed-since <ref>` keeps
  findings in files changed since the merge base.
- **The GitHub Action works from any repository**
  (`uses: pandeyaby/ZERODAY/.github/actions/zeroday-locate-gate@v0.9.0`): it runs
  its own ZERODAY (the published `zeroday-cli` for release tags), scans the
  caller's workspace, and adds `advisory`, `baseline`, `changed-since` and
  `offline` inputs plus a `new-finding-count` output. Guide:
  [`docs/github-action.md`](./docs/github-action.md).
- CWE-611: libxml2 `NOENT` / `DTDLOAD` flags are a configuration candidate.

### Changed
- `locate --rules --cve` no longer fails for CVEs outside the bundled map: the
  CWE comes from OSV, and dependency matching runs even when the CWE has no code
  rules (instead of *NOT SCANNED*).
- SARIF `partialFingerprints.primaryLocationLineHash` is now the stable
  fingerprint (was CWE + file + rank). **Existing Code Scanning alerts from
  ZERODAY are re-keyed once** on the first 0.9 upload.
- Action: `run-unit-tests` now defaults to `false` (it runs ZERODAY's own test
  suite); `working-directory` is deprecated and ignored for the CLI location.

## 0.8.0

### Added
- **Code-aware rules engine** for `locate --rules`: JavaScript / TypeScript, Python,
  Java and Go are parsed with tree-sitter (bundled WASM grammars in `grammars/`,
  no native build) and request input is traced to dangerous calls through
  assignments, string building, branches (with constant folding), switch / match,
  loops, collections and same-file helper functions. Validation guards with an
  early exit and per-CWE sanitizers (HTML escaping protects HTML output, not SQL)
  are understood.
- **10 CWEs** in rules mode (was 3): 89 SQL injection, 79 XSS, 22 path traversal,
  78 OS command injection, 94 code injection, 502 unsafe deserialization,
  918 SSRF, 611 XXE, 798 hard-coded credentials, 601 open redirect.
- Evidence notes name where the input came from: *Request input from line 3
  (`req.query.name`) reaches this call.* Request-input findings (score 92) rank
  above dynamically built values (~72) and dangerous-API use (60).
- **`npm run bench`** and [`docs/benchmark.md`](./docs/benchmark.md): precision /
  recall on OWASP Benchmark Java and Python (downloaded on demand, not
  redistributed) and a maintainer-written JS/TS + Go corpus (`bench/corpus`).
  High-confidence scores: Java 57.7, Python 53.7. CI fails if the corpus score
  drops below 95.

### Changed
- CWE-89 / 79 / 22 findings in JS/TS, Python, Java and Go now come from the new
  engine (different titles and scores); Ruby, PHP and C# keep the line heuristics.
- `runRulesLocalization()` is now async.
- npm package `zeroday-cli` adds the `web-tree-sitter` dependency (pure WASM).

## 0.7.0

### Breaking
- `locate --rules` with a CWE that has no rules (anything but CWE-89 / CWE-79 /
  CWE-22) now prints **NOT SCANNED** and exits `2` instead of reporting
  `0 findings`. `report.json` / SARIF carry `summary.unsupportedCwe: true`.

### Added
- **npm package `zeroday-cli`**: `npx zeroday-cli <command>` or
  `npm i -g zeroday-cli` → `zeroday`. CLI-only (commander + tsx), no Next.js.
- **Docker image on GHCR** (`ghcr.io/pandeyaby/zeroday`) published on version tags.
- **Stability contract** ([`docs/stability.md`](./docs/stability.md)): stable
  core commands `mvp`, `locate`, `verify`, `operate`, `doctor`; output files;
  exit codes. `zeroday --help` groups core vs experimental commands.
- Release workflow (`.github/workflows/release.yml`) and a CI `quality` job:
  typecheck, lint, Next.js build, Docker build, npm pack + install smoke test.

### Fixed
- `npm run build` and `docker build` failed (TypeScript import extensions,
  missing `public/`).
- CWE-22 rules flagged every `require('../x')` / `import … from '../x'`; they now
  skip module loading and only count `../` inside filesystem calls. Also catches
  `path.resolve(…req…)` and `readFileSync(a + b)`.
- One version everywhere: CLI `--version`, SARIF `tool.driver.version`, inventory
  SARIF and `/api/health` all read `package.json` (were 0.6.0 / 0.3.0 / 0.5.0).

### Changed
- README leads with what ZERODAY does, a keyless "scan your own repo" path,
  coverage, outputs and exit codes; trust / reproducibility material moved to
  "Verify it yourself".
- Example ownership output uses a placeholder maintainer identity.
