/** Output of `zeroday guard`: terminal, GitHub annotations, Markdown, SARIF, GitLab Code Quality. */

import { ZERODAY_VERSION } from "../version";
import type { GuardFinding, GuardResult } from "./index";

/** File names come from the change under review: keep them on one line and free of control characters. */
function clean(s: string): string {
  return s.replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, "?");
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
const inTests = (r: GuardResult) => (r.inTests > 0 ? ` · ${plural(r.inTests, "weaker finding")} in tests or vendored code not listed (--strict)` : "");

const SCOPE: Record<GuardResult["scope"], string> = {
  staged: "staged changes",
  since: "changes since the base commit",
  "working-tree": "uncommitted changes",
};

export function verdict(r: GuardResult): string {
  const blocking = r.findings.filter((f) => f.blocking).length;
  const warnings = r.findings.length - blocking;
  const parts = [blocking > 0 ? `${plural(blocking, "new finding")} to review` : "no new blocking findings"];
  if (warnings > 0) parts.push(plural(warnings, "warning"));
  if (r.antares?.suggestions.length) parts.push(`${plural(r.antares.suggestions.length, "file")} Antares would review`);
  if (r.notChecked.length > 0) parts.push("PARTIAL: some changed code was not checked");
  return parts.join(" · ");
}

/** `path:line: error: [CWE-89] …` — the shape editors and CI log parsers already understand. */
export function toText(r: GuardResult): string {
  const L: string[] = [];
  for (const f of r.findings) {
    L.push(`${location(f)}: ${f.blocking ? "error" : "warning"}: [${f.cwe}] ${clean(f.title)} — ${clean(f.note)}`);
  }
  for (const f of r.suppressed) L.push(`${location(f)}: note: [${f.cwe}] accepted: ${clean(f.reason)}`);
  for (const s of r.antares?.suggestions ?? []) L.push(`${clean(s.file).replace(/^:/, "./:")}:1: note: [${s.cwes.join(", ")}] Antares suggests a review: ${clean(s.title)}`);
  if (L.length > 0) L.push("");
  L.push(`ZERODAY guard: ${verdict(r)}`);
  L.push(
    `  ${SCOPE[r.scope]} · ${plural(r.filesChanged, "file")} changed · ${r.existing} existing in affected files (not blocking) · ${r.fixed} fixed · ${r.suppressed.length} accepted${inTests(r)}`,
  );
  if (r.antares) L.push(`  Antares (${clean(r.antares.model)}) read ${plural(r.antares.filesRead, "file")} for ${r.antares.cwes.join(", ")} in ${r.antares.seconds}s; suggestions never block`);
  for (const n of r.notChecked.slice(0, 20)) L.push(`  NOT CHECKED ${clean(n)}`);
  if (r.notChecked.length > 20) L.push(`  NOT CHECKED … and ${r.notChecked.length - 20} more`);
  if (!r.ok) L.push("  Fix it, or accept it with a comment on the line above: zeroday-ignore CWE-NN: reason");
  L.push("  Static rules for 10 CWEs; candidates for human review. No finding is not proof the change is safe.");
  return L.join("\n");
}

function location(f: GuardFinding): string {
  const file = clean(f.file);
  // "::" at the start of a log line is a GitHub workflow command.
  return `${file.startsWith(":") ? "./" : ""}${file}:${f.line}`;
}

/** GitHub workflow commands: inline annotations on the pull request, no permissions needed. */
export function toAnnotations(r: GuardResult): string {
  const data = (s: string) => clean(s).replace(/%/g, "%25");
  const prop = (s: string) => data(s).replace(/:/g, "%3A").replace(/,/g, "%2C");
  const suggestions = (r.antares?.suggestions ?? []).map(
    (s) => `::notice file=${prop(s.file)},title=${prop(`Antares ${s.cwes.join(" ")}`)}::${data(`Suggests a review: ${s.title}`)}`,
  );
  return r.findings
    .map(
      (f) =>
        `::${f.blocking ? "error" : "warning"} file=${prop(f.file)},line=${f.line},endLine=${f.endLine},title=${prop(`ZERODAY ${f.cwe}`)}::${data(`${f.title} — ${f.note}`)}`,
    )
    .concat(suggestions)
    .join("\n");
}

const md = (s: string) => clean(s).replace(/[\\`*_{}[\]<>|#!@]/g, "\\$&");
const code = (s: string) => `\`${clean(s).replace(/`/g, "'").replace(/\|/g, "\\|")}\``;

export function toMarkdown(r: GuardResult): string {
  const L = [`## ZERODAY guard — ${verdict(r)}`, ""];
  if (r.findings.length > 0) {
    L.push("| | Where | CWE | What |", "|--|--|--|--|");
    for (const f of r.findings) {
      L.push(`| ${f.blocking ? "**review**" : "warning"} | ${code(`${f.file}:${f.line}`)} | ${f.cwe} | ${md(f.title)}. ${md(f.note)} |`);
    }
    L.push("");
  }
  if (r.antares) {
    L.push(`**Antares** (${code(r.antares.model)}) read ${plural(r.antares.filesRead, "file")} for ${r.antares.cwes.join(", ")}:`, "");
    if (r.antares.suggestions.length === 0) L.push(`- nothing to suggest in the changed files${r.antares.unfinished.length ? ", but its review did not finish" : ""}`);
    for (const s of r.antares.suggestions) L.push(`- review ${code(s.file)} for ${s.cwes.join(", ")}: ${md(s.title)}`);
    L.push("", "_Suggestions from a model. They never block, may be wrong, and may concern code that was there before._", "");
  }
  if (r.suppressed.length > 0) {
    L.push("**Accepted in this change** (`zeroday-ignore`):", "");
    for (const f of r.suppressed) L.push(`- ${code(`${f.file}:${f.line}`)} ${f.cwe}: ${md(f.reason)}`);
    L.push("");
  }
  if (r.notChecked.length > 0) {
    L.push("**Not checked** (not a clean result for these):", "");
    for (const n of r.notChecked.slice(0, 50)) L.push(`- ${md(n)}`);
    if (r.notChecked.length > 50) L.push(`- … and ${r.notChecked.length - 50} more`);
    L.push("");
  }
  L.push(
    `${plural(r.filesChanged, "file")} changed · ${r.existing} existing findings in affected files (not blocking) · ${r.fixed} fixed${inTests(r)}`,
    "",
    "_Candidates for human review, not proof of exploitability. No finding is not proof the change is safe._",
  );
  return L.join("\n") + "\n";
}

export function toGuardSarif(r: GuardResult): object {
  const cwes = [...new Set(r.findings.map((f) => f.cwe))];
  return {
    $schema: "https://json.schemastore.org/sarif-2.1.0.json",
    version: "2.1.0",
    runs: [
      {
        tool: {
          driver: {
            name: "ZERODAY guard",
            version: ZERODAY_VERSION,
            informationUri: "https://github.com/pandeyaby/ZERODAY",
            rules: cwes.map((id) => ({
              id,
              name: id,
              shortDescription: { text: `${id} introduced by a change` },
              helpUri: `https://cwe.mitre.org/data/definitions/${id.slice(4)}.html`,
            })),
          },
        },
        results: r.findings.map((f) => ({
          ruleId: f.cwe,
          ruleIndex: cwes.indexOf(f.cwe),
          level: f.blocking ? "error" : "warning",
          message: { text: `${f.title} — ${f.note} (Candidate for human review.)` },
          locations: [
            {
              physicalLocation: {
                artifactLocation: { uri: f.file.split("/").map(encodeURIComponent).join("/"), uriBaseId: "%SRCROOT%" },
                region: { startLine: f.line, endLine: f.endLine },
              },
            },
          ],
          partialFingerprints: { "zerodayGuard/v1": f.fingerprint },
          baselineState: "new",
        })),
      },
    ],
  };
}

/** GitLab Code Quality report: shown in the merge request on every GitLab tier. */
export function toCodeQuality(r: GuardResult): object[] {
  return r.findings.map((f) => ({
    description: `[${f.cwe}] ${f.title} — ${f.note}`,
    check_name: f.ruleId,
    fingerprint: f.fingerprint,
    severity: f.blocking ? "critical" : "minor",
    location: { path: f.file, lines: { begin: f.line } },
  }));
}
