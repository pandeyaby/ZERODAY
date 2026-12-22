# Connect a repository: check every change

`zeroday guard` checks a change for vulnerabilities it introduces.
`zeroday connect` wires it into a repository. No account, no key, no server:
the code stays on the machine or CI runner that already has it.

```bash
cd your-repo
npx zeroday-cli connect          # picks what fits; --dry-run shows it first
```

| Where | What `connect` writes | When it runs |
|-------|-----------------------|--------------|
| Commit | git `pre-commit` hook (your clone only) | every `git commit`, on what is staged |
| GitHub | `.github/workflows/zeroday-guard.yml` | every pull request, merge queue entry and push to `main` / `master` |
| GitLab | `.gitlab/zeroday-guard.yml` + include | every merge request; findings show through Code Quality |
| VS Code | `.vscode/tasks.json` | **Run Task → ZERODAY: check my changes**; findings appear in Problems |

Name targets to choose yourself: `connect github hook`. Files it did not write
are never changed; it prints what to add instead. Commit the CI file, then
**make the check required** (GitHub: branch protection or a ruleset · GitLab:
*Pipelines must succeed*). Until then it reports but does not stop a merge.

## What it reports

`guard` scans the source before and after the change and reports the difference.

- **Existing findings never block.** There is no baseline file to keep.
- **Linked files are read too**, so a change that sends request input to an
  unchanged file is found. Files the change cannot affect are left out, which
  keeps the hook fast: about a second for a one-file change in a 5,000-file tree.
- **Blocking:** request input traced to a dangerous call (the *high confidence*
  point in [`benchmark.md`](./benchmark.md)). Weaker findings, and findings in
  tests, are warnings. `--strict` blocks on the weaker ones too.
- **Not checked is said out loud.** Changed files in languages without rules,
  oversized files and files that failed to parse are listed, and the result says
  `PARTIAL`. `--fail-on-partial` turns that into a failure.

| Exit | Meaning |
|------|---------|
| `0` | no new blocking finding |
| `1` | new blocking finding |
| `2` | the change could not be checked (or `--fail-on-partial`) |

Accept a reviewed finding on the line above it. The reason is required, and the
pull request summary lists it:

```js
// zeroday-ignore CWE-89: table name comes from a fixed list
```

## Any other CI

The command is the same everywhere. It needs Node.js 20+, git and full history:

```bash
cd / && npx --yes zeroday-cli@<version> guard --since <target branch or commit> --repo <checkout>
```

| CI | `--since` |
|----|-----------|
| Azure Pipelines | `origin/${SYSTEM_PULLREQUEST_TARGETBRANCH#refs/heads/}` with `fetchDepth: 0` |
| Bitbucket Pipelines | `origin/$BITBUCKET_PR_DESTINATION_BRANCH` with `clone: depth: full` |
| Jenkins (multibranch) | `origin/$CHANGE_TARGET` |

These three follow each vendor's documented variables; they have not been run on
those services. Run npx from `/`, not from the checkout: npm reads `.npmrc` from
the current folder, so a change could otherwise replace the scanner.

`--output <dir>` writes `guard.json`, `guard.sarif`, `guard.md` and
`gl-code-quality-report.json`.

## A whole organization

- **GitHub:** put the workflow in one central repository and require it with an
  organization ruleset (*Require workflows to pass before merging*). A pull
  request can then not edit it away.
- **GitLab:** include the job from a central project with a compliance or
  pipeline execution policy.
- Mirror `zeroday-cli` in your internal npm registry if runners have no
  internet access. `guard` itself makes no network calls.

## Limits

- Static rules for 10 CWEs in JavaScript / TypeScript, Python, Java and Go;
  three of them, as line patterns, in PHP, Ruby and C#. It catches known
  *kinds* of mistakes in new code. It cannot promise to find every unknown
  vulnerability, and no finding is not proof a change is safe. Measured accuracy:
  [`benchmark.md`](./benchmark.md).
- It does not check dependencies for published CVEs. Use Dependabot or
  OSV-Scanner for that, and `zeroday locate --cve …` to see where one matters.
- Antares is not used here: it needs a GPU endpoint. Run `zeroday scan`
  on a schedule for model-assisted review.
- A developer can skip the local hook (`--no-verify`). The required CI check is
  the control.
