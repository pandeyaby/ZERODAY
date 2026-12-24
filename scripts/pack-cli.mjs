#!/usr/bin/env node
/**
 * Stage the npm package for the ZERODAY CLI (`npx zeroday-cli`).
 *
 * The repo root package.json is the private Next.js Desk app. The published
 * package is CLI-only and already compiled: the TypeScript files the CLI loads
 * become .mjs files at the same paths, readable and with their comments.
 * Nothing is compiled on the user's machine, so the only dependencies are
 * commander and web-tree-sitter (pure WASM). Neither has dependencies of its
 * own, and both are pinned to the version the tests ran with: every npm, yarn
 * and pnpm user gets the same code.
 *
 * Usage:
 *   node scripts/pack-cli.mjs            # stage → dist/npm/ and `npm pack` a tarball
 *   node scripts/pack-cli.mjs --no-pack  # stage only
 *   (publish: cd dist/npm && npm publish --provenance --access public)
 */

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { builtinModules } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";

export const NPM_PACKAGE_NAME = "zeroday-cli";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outArg = process.argv.indexOf("--out");
/** --out <new folder>: stage somewhere else (tests). */
const out = outArg > 0 ? path.resolve(process.argv[outArg + 1]) : path.join(root, "dist", "npm");

/** Paths copied into the package (relative to repo root). */
const INCLUDE = [
  "bin",
  "grammars",
  "data",
  "fixtures",
  "docs",
  "examples",
  "scripts",
  "LICENSE",
  "NOTICE",
  "README.md",
  "SECURITY.md",
  "SCOPE_AND_AUTHORIZATION.md",
  "SUPPORT.md",
  "CHANGELOG.md",
];

/** Bulky paths the CLI never reads. */
const EXCLUDE = new Set([
  "docs/images",
  "docs/media",
  "scripts/demo-video",
]);

/** Development scripts in TypeScript need the repo (and tsx) to run. */
const EXCLUDE_FILE = /^(?:bench.*|paired-probe-sample-report)\.ts$|^(?:pack-cli|assert-cli-install)\.mjs$|\.(db|db-shm|db-wal)$|^zeroday-store\.json$|^\.DS_Store$/;

/**
 * npmjs.com renders the README without the repo around it (and docs/images is not
 * packed): point relative links and images at the matching GitHub tag.
 */
export function absoluteReadmeLinks(md, version) {
  const ref = `v${version}`;
  const blob = `https://github.com/pandeyaby/ZERODAY/blob/${ref}/`;
  const raw = `https://raw.githubusercontent.com/pandeyaby/ZERODAY/${ref}/`;
  return md
    .replace(/(!\[[^\]]*\]\(|<img [^>]*src=")\.\/([^)"]+)/g, (_m, pre, rel) => `${pre}${raw}${rel}`)
    .replace(/(\]\()\.\/([^)]+)/g, (_m, pre, rel) => `${pre}${blob}${rel}`)
    .replace(/(<a [^>]*href=")\.\/([^"]+)/g, (_m, pre, rel) => `${pre}${blob}${rel}`);
}

function copy(rel) {
  if (EXCLUDE.has(rel)) return;
  const src = path.join(root, rel);
  if (!fs.existsSync(src)) return;
  const stat = fs.statSync(src);
  if (stat.isDirectory()) {
    for (const name of fs.readdirSync(src)) copy(path.join(rel, name));
    return;
  }
  if (EXCLUDE_FILE.test(path.basename(rel))) return;
  const dest = path.join(out, rel);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
  fs.chmodSync(dest, stat.mode);
}

/** Where the version import of src/version.ts points in the package. */
const PACKAGE_INFO = "package-info.mjs";

/** The repo file an import names, or undefined for a package / Node built-in. */
function resolveImport(from, spec) {
  if (!spec.startsWith(".") && !spec.startsWith("@/")) return undefined;
  const base = spec.startsWith("@/") ? path.join("src", spec.slice(2)) : path.join(path.dirname(from), spec);
  const hit = [base, `${base}.ts`, path.join(base, "index.ts")].find((p) => {
    const st = fs.statSync(path.join(root, p), { throwIfNoEntry: false });
    return st?.isFile();
  });
  if (!hit) throw new Error(`${from}: cannot resolve ${spec}`);
  return hit;
}

/** Compile one file; returns the code and the repo files it imports. */
function compile(rel) {
  const deps = [];
  const packages = new Set();
  const rewrite = (literal) => {
    const target = resolveImport(rel, literal.text);
    if (!target) {
      if (!literal.text.startsWith("node:") && !builtinModules.includes(literal.text)) packages.add(literal.text);
      return literal;
    }
    let to = PACKAGE_INFO;
    if (target !== "package.json") {
      if (!target.endsWith(".ts")) throw new Error(`${rel}: unsupported import ${literal.text}`);
      deps.push(target);
      to = target.replace(/\.ts$/, ".mjs");
    }
    const out = path.relative(path.dirname(rel), to).split(path.sep).join("/");
    return ts.factory.createStringLiteral(out.startsWith(".") ? out : `./${out}`);
  };
  // Runs after types are erased, so type-only imports are already gone.
  const imports = (ctx) => (file) => {
    const visit = (n) => {
      if (ts.isImportDeclaration(n)) {
        return ctx.factory.updateImportDeclaration(n, n.modifiers, n.importClause, rewrite(n.moduleSpecifier), n.attributes);
      }
      if (ts.isExportDeclaration(n) && n.moduleSpecifier) {
        return ctx.factory.updateExportDeclaration(n, n.modifiers, n.isTypeOnly, n.exportClause, rewrite(n.moduleSpecifier), n.attributes);
      }
      if (ts.isCallExpression(n) && n.expression.kind === ts.SyntaxKind.ImportKeyword) {
        if (!ts.isStringLiteral(n.arguments[0])) throw new Error(`${rel}: import() needs a literal path`);
        return ctx.factory.updateCallExpression(n, n.expression, undefined, [rewrite(n.arguments[0])]);
      }
      return ts.visitEachChild(n, visit, ctx);
    };
    return ts.visitNode(file, visit);
  };
  const { outputText } = ts.transpileModule(fs.readFileSync(path.join(root, rel), "utf8"), {
    fileName: rel,
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, isolatedModules: true },
    transformers: { after: [imports] },
  });
  return { code: outputText, deps, packages };
}

/** Compile cli/index.ts and everything it loads. */
function compileCli(version) {
  const queue = ["cli/index.ts"];
  const seen = new Set(queue);
  while (queue.length > 0) {
    const rel = queue.pop();
    const { code, deps, packages } = compile(rel);
    for (const p of packages) {
      if (!RUNTIME_DEPENDENCIES.includes(p)) throw new Error(`${rel} imports ${p}, which the CLI package does not depend on`);
    }
    const dest = path.join(out, rel.replace(/\.ts$/, ".mjs"));
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, code);
    for (const d of deps) {
      if (!seen.has(d)) {
        seen.add(d);
        queue.push(d);
      }
    }
  }
  fs.writeFileSync(path.join(out, PACKAGE_INFO), `export default ${JSON.stringify({ version })};\n`);
  return seen.size;
}

const RUNTIME_DEPENDENCIES = ["commander", "web-tree-sitter"];

/** Dependencies are published at the exact versions in the repo's package-lock.json, not as ranges. */
export function buildManifest(rootPkg, rootLock) {
  return {
    name: NPM_PACKAGE_NAME,
    version: rootPkg.version,
    description:
      "ZERODAY CLI — rank which files in your repo matter for a CWE / CVE / GHSA and emit SARIF + hashed evidence for human review. Keyless and offline by default. Not a Cisco product.",
    license: rootPkg.license,
    repository: { type: "git", url: "git+https://github.com/pandeyaby/ZERODAY.git" },
    homepage: "https://github.com/pandeyaby/ZERODAY#readme",
    bugs: { url: "https://github.com/pandeyaby/ZERODAY/issues" },
    keywords: ["security", "sarif", "cwe", "cve", "ghsa", "vulnerability", "localization", "appsec"],
    bin: { zeroday: "bin/zeroday.mjs" },
    engines: rootPkg.engines,
    os: rootPkg.os,
    dependencies: Object.fromEntries(
      RUNTIME_DEPENDENCIES.map((name) => {
        const pkg = rootLock.packages[`node_modules/${name}`];
        if (!pkg) throw new Error(`${name} is not in package-lock.json`);
        const own = Object.keys({ ...pkg.dependencies, ...pkg.optionalDependencies, ...pkg.peerDependencies });
        if (own.length > 0) throw new Error(`${name} now depends on ${own.join(", ")}: users would get untested versions of it`);
        return [name, pkg.version];
      }),
    ),
  };
}

function main() {
  const rootPkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });
  const rootLock = JSON.parse(fs.readFileSync(path.join(root, "package-lock.json"), "utf8"));
  for (const rel of INCLUDE) copy(rel);
  const compiled = compileCli(rootPkg.version);
  fs.writeFileSync(path.join(out, "README.md"), absoluteReadmeLinks(fs.readFileSync(path.join(root, "README.md"), "utf8"), rootPkg.version));
  fs.writeFileSync(
    path.join(out, "package.json"),
    `${JSON.stringify(buildManifest(rootPkg, rootLock), null, 2)}\n`,
  );
  console.log(`Staged ${NPM_PACKAGE_NAME}@${rootPkg.version} → ${path.relative(root, out)}/ (${compiled} files compiled)`);

  if (!process.argv.includes("--no-pack")) {
    const tgz = execFileSync("npm", ["pack", "--pack-destination", path.join(root, "dist")], {
      cwd: out,
      encoding: "utf8",
    })
      .trim()
      .split("\n")
      .pop();
    console.log(`Tarball: dist/${tgz}`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
