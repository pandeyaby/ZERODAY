#!/usr/bin/env node
/**
 * Fail-closed CI / release check: installing the packed CLI gives exactly the
 * tested dependency versions (package-lock.json, hashes included) and nothing else.
 *
 * Usage: node scripts/assert-cli-install.mjs <folder where the tarball was installed>
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => JSON.parse(fs.readFileSync(p, "utf8")).packages;
const installed = read(path.join(process.argv[2] ?? ".", "node_modules", ".package-lock.json"));
const tested = read(path.join(root, "package-lock.json"));

const problems = [];
const names = Object.keys(installed).filter((k) => k !== "node_modules/zeroday-cli");
for (const key of names) {
  const got = installed[key];
  const want = tested[key];
  if (got.version !== want?.version || got.integrity !== want.integrity) {
    problems.push(`${key}@${got.version} is not the tested version (${want?.version ?? "not in package-lock.json"})`);
  }
  if (got.hasInstallScript) problems.push(`${key} runs a script on install`);
}
if (!installed["node_modules/zeroday-cli"] || names.length === 0) problems.push("zeroday-cli is not installed there");
if (problems.length > 0) {
  for (const p of problems) console.error(`::error::${p}`);
  process.exit(1);
}
console.log(`Installed exactly as tested: ${names.map((k) => `${k.slice("node_modules/".length)}@${installed[k].version}`).join(", ")}`);
