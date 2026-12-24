/**
 * Rules locate — keyless in-repo CWE analysis (Keyless K1).
 *
 * JS/TS, Python, Java and Go files go through the tree-sitter engine
 * (src/locate/engine: request-input → sink value tracking). Other source files
 * fall back to the thin line heuristics for CWE-89 / CWE-79 / CWE-22.
 *
 * Explicit mode: "rules". No Semgrep binary, no Antares, no network, no Docker.
 * Honest: not Antares File F1; localization ≠ exploitability.
 */

import fs from "node:fs";
import path from "node:path";
import type { AdvisoryRef, LocalizationResult, TraceStep } from "../types";
import { analyzeProject, type TreeCache } from "../engine/analyze";
import { langForPath } from "../engine/grammar";
import { MAX_FILE_BYTES, walkSourceFiles, type WalkedFile } from "./walk";
import { hitsToRankedFiles, scanRepoForCwe89, type RuleHit } from "./cwe-89";
import { matchAdvisory, type AdvisoryMatch } from "../advisory/match";
import { scanRepoForCwe79 } from "./cwe-79";
import { scanRepoForCwe22 } from "./cwe-22";

export const RULES_MODEL_ID = "zeroday/rules-heuristics";

/** CWEs with rules. Anything else is reported as not scanned. */
export const RULES_SUPPORTED_CWES = [
  "CWE-89",
  "CWE-79",
  "CWE-22",
  "CWE-78",
  "CWE-94",
  "CWE-502",
  "CWE-918",
  "CWE-611",
  "CWE-798",
  "CWE-601",
] as const;

/** Languages the tree-sitter engine understands (by extension). */
export const RULES_ENGINE_LANGUAGES = ["JavaScript", "TypeScript", "Python", "Java", "Go"] as const;

/** Line-heuristic fallbacks for files the engine does not parse (Ruby, PHP, C#, SQL…). */
const FALLBACK: Record<string, (files: WalkedFile[]) => { hits: RuleHit[] }> = {
  "CWE-89": scanRepoForCwe89,
  "CWE-79": scanRepoForCwe79,
  "CWE-22": scanRepoForCwe22,
};

const HONEST_WARNINGS = [
  "Rules mode: in-repo syntax-tree analysis + heuristics — not Antares inference and not Antares File F1.",
  "Localization only: ranked files are candidates for human review — not proof of exploitability.",
  "No Semgrep binary dependency; Docker not required (CI-safe). Source code never leaves the machine; for CVE / GHSA ids only public advisory metadata is read from api.osv.dev (cached; none with --offline).",
  "No PoC / exploit / payload content is emitted.",
];

/** Display name for a source file the tree-sitter engine does not parse. */
const OTHER_LANGUAGE: Record<string, string> = { ".php": "PHP", ".rb": "Ruby", ".cs": "C#" };

/** Count files the engine does not parse, by language (.sql is data, not code that handles requests). */
function otherLanguages(files: WalkedFile[]): { count: number; languages: Record<string, number> } {
  const languages: Record<string, number> = {};
  let count = 0;
  for (const f of files) {
    const ext = path.extname(f.relPath).toLowerCase();
    if (ext === ".sql") continue;
    const name = OTHER_LANGUAGE[ext] ?? ext.slice(1);
    languages[name] = (languages[name] ?? 0) + 1;
    count += 1;
  }
  return { count, languages };
}

export const describeLanguages = (languages: Record<string, number>): string =>
  Object.entries(languages)
    .sort((a, b) => b[1] - a[1])
    .map(([name, n]) => `${n} ${name}`)
    .join(", ");

function normalizeCwe(cweId: string): string {
  const m = String(cweId).match(/CWE-?(\d{1,4})/i);
  return m ? `CWE-${m[1]}` : cweId.toUpperCase();
}

function excerpt(lines: string[], startLine: number, endLine: number): string {
  const from = Math.max(0, startLine - 2);
  const to = Math.min(lines.length, Math.max(endLine, startLine) + 1);
  return lines.slice(from, to).join("\n").slice(0, 400);
}

/** Run the tree-sitter engine over every file it can parse, as one project (cross-file). */
async function runEngine(
  root: string,
  files: WalkedFile[],
  cweIds: string[],
  trees?: TreeCache,
): Promise<{ hitsByCwe: Map<string, RuleHit[]>; parsed: number; failed: number; failedPaths: string[] }> {
  const inputs: Array<{ relPath: string; lang: NonNullable<ReturnType<typeof langForPath>>; source: string }> = [];
  let failed = 0;
  const failedPaths: string[] = [];
  for (const f of files) {
    const lang = langForPath(f.relPath);
    if (!lang) continue;
    try {
      inputs.push({ relPath: f.relPath, lang, source: fs.readFileSync(f.absPath, "utf8") });
    } catch {
      failed += 1;
      failedPaths.push(f.relPath);
    }
  }
  let goModule: string | undefined;
  try {
    goModule = /^module\s+(\S+)/m.exec(fs.readFileSync(path.join(root, "go.mod"), "utf8"))?.[1];
  } catch {
    /* not a Go module */
  }
  const result = await analyzeProject(inputs, new Set(cweIds), { goModule, trees });
  failed += result.failed.length;
  failedPaths.push(...result.failed);
  const hitsByCwe = new Map<string, RuleHit[]>(cweIds.map((c) => [c, []]));
  for (const input of inputs) {
    const found = result.hits.get(input.relPath);
    if (!found?.length) continue;
    const lines = input.source.split(/\r?\n/);
    for (const h of found) {
      hitsByCwe.get(h.cwe)?.push({
        ruleId: h.ruleId,
        filePath: input.relPath,
        startLine: h.startLine,
        endLine: h.endLine,
        title: h.title,
        note: h.note,
        excerpt: excerpt(lines, h.startLine, h.endLine),
        score: h.score,
      });
    }
  }
  return { hitsByCwe, parsed: inputs.length - result.failed.length, failed, failedPaths };
}

export interface CodeHit extends RuleHit {
  cwe: string;
}

/** Every rules hit in a tree, line by line, for all covered CWEs (used by `zeroday guard`). */
export async function allRuleHits(root: string, only?: ReadonlySet<string>, trees?: TreeCache): Promise<{
  hits: CodeHit[];
  /** Files that were read, relative to `root`. */
  scanned: Set<string>;
  /** Files the engine could not analyze. */
  failed: string[];
  truncated?: { limit: number };
}> {
  const { files: walked, truncated } = walkSourceFiles(root);
  const files = only ? walked.filter((f) => only.has(f.relPath)) : walked;
  const engine = await runEngine(root, files, [...RULES_SUPPORTED_CWES], trees);
  const others = files.filter((f) => !langForPath(f.relPath));
  const hits: CodeHit[] = [];
  for (const cwe of RULES_SUPPORTED_CWES) {
    for (const h of engine.hitsByCwe.get(cwe) ?? []) hits.push({ ...h, cwe });
    for (const h of FALLBACK[cwe]?.(others).hits ?? []) hits.push({ ...h, cwe });
  }
  return {
    hits,
    scanned: new Set(files.map((f) => f.relPath)),
    failed: engine.failedPaths,
    ...(truncated ? { truncated } : {}),
  };
}

/** CWEs whose rules do not read this file's language ([] = all covered CWEs apply). */
export function cwesNotCovering(filePath: string): string[] {
  if (langForPath(filePath)) return [];
  return RULES_SUPPORTED_CWES.filter((c) => !FALLBACK[c]);
}

/**
 * Work shared by several rules runs over the same tree (`scan` runs every
 * covered CWE): one walk and one engine pass instead of one per CWE.
 */
export interface RulesShared {
  walk?: ReturnType<typeof walkSourceFiles>;
  engine?: ReturnType<typeof runEngine>;
}

/**
 * Run rules against a local repo (or snapshot path).
 */
export async function runRulesLocalization(
  advisory: AdvisoryRef,
  targetRepo: string,
  opts: { offline?: boolean; shared?: RulesShared } = {},
): Promise<LocalizationResult> {
  const cweId = normalizeCwe(advisory.cweId);
  const root = path.resolve(targetRepo);
  const shared = opts.shared;
  const walked = shared?.walk ?? walkSourceFiles(root);
  if (shared) shared.walk = walked;
  const { files, skipped, warnings: walkWarnings, truncated } = walked;

  const explorationTrace: TraceStep[] = [];
  let unsupportedCwe = false;
  let notScannedFiles: { count: number; languages: Record<string, number> } | undefined;
  let rankedFiles = hitsToRankedFiles([], cweId);
  const hits: RuleHit[] = [];
  const warnings: string[] = [...HONEST_WARNINGS, ...walkWarnings];

  if (truncated) {
    warnings.push(
      `PARTIAL: the scan stopped at ${truncated.limit} source files; the rest of the repository was NOT checked. ` +
        "Zero findings there is not a clean result. Scan sub-directories separately, or raise ZERODAY_RULES_MAX_FILES.",
    );
  }
  if (skipped > 0) {
    warnings.push(
      `PARTIAL: ${skipped} source file(s) larger than ${Math.round(MAX_FILE_BYTES / 1024)} KiB (or unreadable) were NOT checked.`,
    );
  }

  if ((RULES_SUPPORTED_CWES as readonly string[]).includes(cweId)) {
    explorationTrace.push({
      step: 1,
      tool: "find",
      command: "rules-walk source extensions",
      summary: `Rules walk listed ${files.length} source file(s).`,
    });

    let engineRun: ReturnType<typeof runEngine>;
    if (shared) {
      shared.engine ??= runEngine(root, files, [...RULES_SUPPORTED_CWES]);
      engineRun = shared.engine;
    } else {
      engineRun = runEngine(root, files, [cweId]);
    }
    const engine = await engineRun;
    explorationTrace.push({
      step: explorationTrace.length + 1,
      tool: "grep",
      command: `rules:engine ${cweId} (tree-sitter: JS/TS, Python, Java, Go)`,
      summary: `Parsed ${engine.parsed} file(s) and tracked request input to ${cweId} sinks.`,
    });
    if (engine.failed > 0) {
      warnings.push(`Rules engine could not analyze ${engine.failed} file(s) (unreadable or parse failure).`);
    }

    hits.push(...(engine.hitsByCwe.get(cweId) ?? []).map((h) => ({ ...h })));
    const fallback = FALLBACK[cweId];
    const otherFiles = files.filter((f) => !langForPath(f.relPath));
    const other = otherLanguages(otherFiles);
    if (fallback && otherFiles.length > 0) {
      hits.push(...fallback(otherFiles).hits);
      explorationTrace.push({
        step: explorationTrace.length + 1,
        tool: "grep",
        command: `rules:${cweId.toLowerCase()} line heuristics (other languages)`,
        summary: `Applied line heuristics to ${otherFiles.length} file(s) the engine does not parse.`,
      });
      if (other.count > 0) {
        warnings.push(
          `${describeLanguages(other.languages)} file(s) were checked for ${cweId} with line patterns only (no data-flow tracking): ` +
            "a finding there is a lead, and no finding is weaker evidence than for JavaScript/TypeScript, Python, Java or Go.",
        );
      }
    } else if (other.count > 0) {
      // Never let "0 findings" read as clean for code the rules cannot read.
      notScannedFiles = other;
      warnings.push(
        `PARTIAL: ${describeLanguages(other.languages)} file(s) were NOT checked for ${cweId} — its rules read JavaScript/TypeScript, Python, Java and Go only. ` +
          "Zero findings in those files is not a clean result.",
      );
      explorationTrace.push({
        step: explorationTrace.length + 1,
        tool: "other",
        command: `rules:${cweId.toLowerCase()} not-scanned (${Object.keys(other.languages).join(", ")})`,
        summary: `${other.count} file(s) in languages without ${cweId} rules were not checked.`,
      });
    }
  } else {
    unsupportedCwe = true;
    explorationTrace.push({
      step: 1,
      tool: "other",
      command: "rules:unsupported-cwe",
      summary: `No rules pack for ${cweId}; repo NOT scanned for it (not a clean negative).`,
    });
    warnings.push(
      `NOT SCANNED: no rules heuristics registered for ${cweId}. ` +
        `Supported: ${RULES_SUPPORTED_CWES.join(", ")}. Zero findings is not a clean negative.`,
    );
  }

  // CVE / GHSA: which packages does the advisory affect, are they installed at an
  // affected version, and where does the code import / call them?
  let advisoryMatch: AdvisoryMatch | undefined;
  if (advisory.kind === "cve" || advisory.kind === "ghsa") {
    advisoryMatch = await matchAdvisory(advisory.id, root, { offline: opts.offline === true });
    if (advisoryMatch.hits.length > 0) {
      // Code-rule hits share the advisory's CWE but are not tied to its package:
      // rank them after the dependency findings and say so.
      const pkgs = [...new Set(advisoryMatch.packages.map((p) => p.name))].join(", ");
      for (const h of hits) {
        h.score -= 100;
        h.note += ` Same CWE as ${advisory.id}, but not linked to ${pkgs || "its package"}.`;
      }
    }
    hits.push(...advisoryMatch.hits);
    warnings.push(...advisoryMatch.notes);
    const pkgs = advisoryMatch.packages.map((p) => `${p.name}@${p.installed}${p.affected ? " (affected)" : ""}`).join(", ");
    explorationTrace.push({
      step: explorationTrace.length + 1,
      tool: "other",
      command: `advisory:osv ${advisory.id} → ${advisoryMatch.advisoryIds.join(", ") || "no data"}`,
      summary: `Dependency exposure: ${advisoryMatch.verdict}${pkgs ? ` — ${pkgs}` : ""}.`,
    });
    if (unsupportedCwe && advisoryMatch.verdict !== "no-data") {
      // The repo was checked for this advisory (dependencies), just not by CWE rules.
      unsupportedCwe = false;
      warnings.push(
        `No code rules for ${cweId}; results come from dependency matching against ${advisoryMatch.advisoryIds.join(", ")}.`,
      );
    }
  }

  hits.sort((a, b) => b.score - a.score || a.filePath.localeCompare(b.filePath));
  rankedFiles = hitsToRankedFiles(hits, cweId);
  for (const h of hits.slice(0, 8)) {
    explorationTrace.push({
      step: explorationTrace.length + 1,
      tool: "grep",
      command: `rules-hit ${h.ruleId} ${h.filePath}:${h.startLine}`,
      summary: `${h.title} @ ${h.filePath}:${h.startLine}`,
    });
  }

  explorationTrace.push({
    step: explorationTrace.length + 1,
    tool: "submit",
    command: "submit_vulnerable_files",
    summary:
      rankedFiles.length > 0
        ? `Submitted ${rankedFiles.length} ranked file(s) from rules analysis.`
        : unsupportedCwe
          ? `Not scanned: no rules for ${cweId}.`
          : "No ranked files from rules analysis (not a claim of cleanliness).",
  });

  return {
    mode: "rules",
    advisory,
    targetRepo: root,
    model: RULES_MODEL_ID,
    generatedAt: new Date().toISOString(),
    rankedFiles,
    explorationTrace,
    warnings,
    posture: {
      localizationOnly: true,
      notExploitProof: true,
      noAutoMerge: true,
      noPoC: true,
    },
    summary: {
      findingCount: rankedFiles.length,
      incompleteReason: null,
      ...(unsupportedCwe ? { unsupportedCwe: true } : {}),
      ...(notScannedFiles ? { notScannedFiles } : {}),
      ...(truncated ? { truncated: { fileLimit: truncated.limit, filesScanned: files.length } } : {}),
      ...(skipped > 0 ? { skippedFiles: skipped } : {}),
      ...(advisoryMatch && advisoryMatch.verdict !== "no-data"
        ? {
            advisoryMatch: {
              verdict: advisoryMatch.verdict,
              advisoryIds: advisoryMatch.advisoryIds,
              packages: advisoryMatch.packages.map(({ ecosystem, name, installed, file, affected, fixed }) => ({
                ecosystem,
                name,
                installed,
                file,
                affected,
                ...(fixed ? { fixed } : {}),
              })),
              symbols: advisoryMatch.symbols,
            },
          }
        : {}),
      terminalCallBudget: explorationTrace.length,
      terminalCallsUsed: explorationTrace.length,
    },
  };
}

export { walkSourceFiles, readFileLines } from "./walk";
export { scanRepoForCwe89, hitsToRankedFiles } from "./cwe-89";
