#!/usr/bin/env node
/**
 * Starts the Desk web UI and decides who may use it.
 *
 *   node scripts/desk-server.mjs dev|start [next options]   # a clone
 *   node desk-server.mjs standalone                          # the Docker image
 *
 * Listening on this machine only (127.0.0.1, the default of a clone): no token.
 * Listening on a network, or in a container, where every request looks the same
 * whoever sent it: a token is always required. Without ZERODAY_UI_TOKEN a random
 * one is made for this run and printed as a link.
 */

import { randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/** Value of the last `-x value`, `--name value` or `--name=value` in args. */
function option(args, short, long) {
  let value;
  args.forEach((a, i) => {
    if (a === short || a === long) value = args[i + 1];
    else if (a.startsWith(`${long}=`)) value = a.slice(long.length + 1);
    else if (a.startsWith(short) && !a.startsWith("--") && a.length > short.length) value = a.slice(short.length).replace(/^=/, "");
  });
  return value;
}

const isLoopback = (host) => host === "localhost" || host === "::1" || /^127\.\d+\.\d+\.\d+$/.test(host);

/** What to run and with which settings. Changes nothing itself. */
export function plan(mode, args, env) {
  const next = { ...env };
  const standalone = mode === "standalone";
  const host = standalone ? "0.0.0.0" : (option(args, "-H", "--hostname") ?? "127.0.0.1");
  const port = standalone ? env.PORT || "3000" : (option(args, "-p", "--port") ?? "3333");
  // Set here and nowhere else, so it cannot be left on for a server that listens on a network.
  delete next.ZERODAY_UI_LOOPBACK;
  let generated = false;
  if (!standalone && isLoopback(host)) next.ZERODAY_UI_LOOPBACK = "1";
  else if (!next.ZERODAY_UI_TOKEN?.trim()) {
    next.ZERODAY_UI_TOKEN = randomBytes(24).toString("hex");
    generated = true;
  }
  if (standalone) next.HOSTNAME = host; // Docker sets HOSTNAME to the container id
  const argv = standalone ? [] : [mode, ...args, "-H", host, "-p", port];
  return { env: next, argv, host, port, generated };
}

export function banner({ env, port, generated }) {
  if (env.ZERODAY_UI_LOOPBACK) return "";
  const lines = generated
    ? [
        "ZERODAY Desk — open this link (it holds the access token for this run):",
        "",
        `  http://localhost:${port}/play?token=${env.ZERODAY_UI_TOKEN}`,
        "",
        "Published on another port? Change it in the link. Set ZERODAY_UI_TOKEN to keep the same token.",
      ]
    : [`ZERODAY Desk — open http://localhost:${port}/play?token=<your ZERODAY_UI_TOKEN>`];
  if (!env.ZERODAY_UI_ALLOWED_HOSTS?.trim()) {
    lines.push("Any other host name than localhost must be listed in ZERODAY_UI_ALLOWED_HOSTS.");
  }
  return `\n${lines.join("\n")}\n`;
}

async function main() {
  const [mode, ...args] = process.argv.slice(2);
  if (!["dev", "start", "standalone"].includes(mode)) {
    console.error("Usage: desk-server.mjs dev|start|standalone [next options]");
    process.exit(2);
  }
  const p = plan(mode, args, process.env);
  for (const k of Object.keys(process.env)) if (!(k in p.env)) delete process.env[k];
  Object.assign(process.env, p.env);
  const text = banner(p);
  if (text) console.log(text);
  if (mode === "standalone") {
    await import(pathToFileURL(path.resolve("server.js")).href);
  } else {
    const bin = createRequire(import.meta.url).resolve("next/dist/bin/next");
    process.argv = [process.argv[0], bin, ...p.argv];
    await import(pathToFileURL(bin).href);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
