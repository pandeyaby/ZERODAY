/**
 * One way to run Antares over several CWEs, shared by `scan` and `guard`:
 * find a healthy endpoint, then `antares sweep` through the official CLI.
 */

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { normalizeCompletionsEndpoint } from "./completions";
import { discoverLiveEndpoint } from "./discover";
import { antaresCliEnv } from "./endpoint-auth";
import { adaptAntaresReport, detectAntaresCli } from "./live";
import { assertLiveEndpointHealthy, resolveLocateMode } from "./live-guard";
import type { RankedFile } from "./types";

export interface AntaresConnection {
  binary: string;
  endpoint: string;
  model: string;
  /** How the endpoint was found. */
  source: string;
}

/** Throws when Antares cannot be used, with what to do about it. */
export async function connectAntares(opts: {
  endpoint?: string;
  model?: string;
  remoteInference?: boolean;
  /** Path of the Antares CLI (default: `antares` on PATH). */
  cli?: string;
}): Promise<AntaresConnection> {
  const cli = detectAntaresCli({ binary: opts.cli });
  if (!cli.binary) throw new Error(`Antares CLI not installed. ${cli.sourceHint}`);
  let { endpoint, model } = opts;
  let remoteInference = opts.remoteInference === true;
  let source = "--endpoint";
  if (!endpoint) {
    const d = await discoverLiveEndpoint({ ...(opts.model ? { model: opts.model } : {}) });
    endpoint = d.endpoint;
    model = model ?? d.model;
    remoteInference = remoteInference || d.remoteInference === true;
    source = d.detail;
  }
  resolveLocateMode({ live: true, endpoint, remoteInference });
  await assertLiveEndpointHealthy({ endpoint: normalizeCompletionsEndpoint(endpoint) });
  return { binary: cli.binary, endpoint, model: model ?? "fdtn-ai/antares-1b", source };
}

export interface SweepResult {
  files: RankedFile[];
  toolCalls: number | null;
  failedToolCalls: number | null;
  incomplete: string | null;
  /** CWEs whose review broke off: no finding there does not mean nothing to find. */
  unfinished: string[];
}

export function sweepAntares(
  c: AntaresConnection,
  opts: { tree: string; repo: string; outputDir: string; cwes: string[]; workers?: number; toolBudget?: number; query?: string; timeoutMs?: number },
): SweepResult {
  const args = [
    "sweep",
    opts.tree,
    "--cwe",
    opts.cwes.join(","),
    "--endpoint",
    normalizeCompletionsEndpoint(c.endpoint),
    "--model",
    c.model,
    "--output",
    opts.outputDir,
    "--report-format",
    "json",
    "--no-tui",
    "--workers",
    String(opts.workers ?? 8),
    ...(opts.toolBudget ? ["--tool-budget", String(opts.toolBudget)] : []),
    ...(opts.query ? ["--query", opts.query] : []),
  ];
  const run = spawnSync(c.binary, args, {
    encoding: "utf8",
    env: antaresCliEnv(c.endpoint, { ANTARES_MODEL: c.model }),
    timeout: opts.timeoutMs ?? 60 * 60 * 1000,
    maxBuffer: 64 * 1024 * 1024,
  });
  const reportPath = path.join(opts.outputDir, "report.json");
  if (!fs.existsSync(reportPath)) {
    throw new Error(`antares sweep produced no report.json (exit ${run.status}): ${`${run.stderr}\n${run.stdout}`.trim().slice(0, 1200)}`);
  }
  const raw = JSON.parse(fs.readFileSync(reportPath, "utf8")) as Record<string, unknown>;
  const adapted = adaptAntaresReport(raw, {
    advisory: { kind: "cwe", id: opts.cwes[0]!, cweId: opts.cwes[0]! },
    repo: opts.repo,
    snapshotPath: opts.tree,
    outputDir: opts.outputDir,
    endpoint: c.endpoint,
    model: c.model,
  });
  const s = (raw.summary ?? {}) as Record<string, unknown>;
  const num = (v: unknown) => (typeof v === "number" ? v : null);
  // One worker per CWE. The CLI reports a worker that broke off here only, not in the summary.
  const rows = Array.isArray(raw.per_cwe_results) ? (raw.per_cwe_results as Array<Record<string, unknown>>) : [];
  const broken = rows.filter((w) => typeof w.error_message === "string" && w.error_message);
  const unfinished = broken.map((w) => String(w.cwe_id));
  const failedWorkers = num(s.failed_workers) ?? 0;
  const reason = broken.length
    ? `${unfinished.join(", ")} (${[...new Set(broken.map((w) => String(w.error_message).slice(0, 200)))].join("; ")})`
    : failedWorkers > 0
      ? `${failedWorkers} of ${num(s.total_workers) ?? "?"} weaknesses`
      : null;
  return {
    files: adapted.rankedFiles,
    toolCalls: num(s.tool_call_count),
    failedToolCalls: num(s.failed_tool_calls),
    incomplete: typeof s.incomplete_reason === "string" ? s.incomplete_reason : reason,
    unfinished,
  };
}
