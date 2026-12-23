#!/usr/bin/env node
// Entry point. The npm package ships the CLI compiled (scripts/pack-cli.mjs)
// and runs it directly. In a clone, the TypeScript sources run through tsx.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const compiled = new URL("../cli/index.mjs", import.meta.url);
if (existsSync(compiled)) {
  await import(compiled.href);
} else {
  const tsxCli = fileURLToPath(import.meta.resolve("tsx/cli"));
  const entry = fileURLToPath(new URL("../cli/index.ts", import.meta.url));
  const r = spawnSync(process.execPath, [tsxCli, entry, ...process.argv.slice(2)], {
    stdio: "inherit",
  });
  if (r.error) {
    console.error(`zeroday: failed to start CLI: ${r.error.message}`);
    process.exit(1);
  }
  if (r.signal) process.kill(process.pid, r.signal);
  process.exit(r.status ?? 1);
}
