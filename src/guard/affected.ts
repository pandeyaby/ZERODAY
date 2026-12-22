/**
 * Which files can a change affect? The rules follow request input across files
 * through imports, so a finding can appear or disappear only in a file linked
 * to a changed one: its callers (they pass values in), and whatever those reach
 * (they receive them). Everything else has the same findings before and after.
 *
 * Links are matched by name, not resolved: a superset of what the engine's
 * Project.resolveCall can follow. tests/guard/affected.test.ts checks that a
 * scan limited to this set gives the same result as a full scan.
 */

import fs from "node:fs";
import path from "node:path";
import { langForPath } from "../locate/engine/grammar";
import { MAX_FILE_BYTES } from "../locate/rules/walk";

const JS_EXT = /\.(?:[cm]?[jt]s|[jt]sx)$/;
const dirKey = (dir: string) => path.posix.basename(dir === "." ? "" : dir) || "<root>";

interface Links {
  /** Names other files can reach this one by. */
  names: string[];
  /** Names this file refers to. */
  refs: string[];
}

function links(rel: string, source: string): Links {
  const lang = langForPath(rel);
  const dir = path.posix.dirname(rel);
  const base = path.posix.basename(rel);
  if (lang === "java") {
    return {
      names: [...source.matchAll(/\b(?:class|interface|enum|record)\s+(\w+)/g)].map((m) => `java:${m[1]}`),
      refs: [...new Set(source.match(/\b[A-Za-z_]\w*/g) ?? [])].map((w) => `java:${w}`),
    };
  }
  if (lang === "go") {
    // A Go package is a folder: files in it see each other without an import.
    const own = `go:${dirKey(dir)}`;
    return { names: [own], refs: [own, ...[...source.matchAll(/"([^"\n]+)"/g)].map((m) => `go:${path.posix.basename(m[1]!)}`)] };
  }
  if (lang === "python") {
    const stem = base.replace(/\.py$/, "");
    const refs = new Set<string>();
    for (const m of source.matchAll(/\b(?:from|import)\b[^\n(;]*(?:\([^)]*\))?/g)) {
      for (const word of m[0].match(/\w+/g) ?? []) refs.add(`py:${word}`);
      const dots = /^from\s+(\.+)/.exec(m[0])?.[1]?.length ?? 0;
      let up = dir;
      for (let i = 1; i < dots; i++) up = path.posix.dirname(up);
      if (dots > 0) refs.add(`py:${dirKey(up)}`);
    }
    // Backslash continuations: take every word of such an import.
    for (const m of source.matchAll(/\b(?:from|import)\b[^\n]*(?:\\\r?\n[^\n]*)+/g)) {
      for (const word of m[0].match(/\w+/g) ?? []) refs.add(`py:${word}`);
    }
    return { names: [`py:${stem}`, ...(stem === "__init__" ? [`py:${dirKey(dir)}`] : [])], refs: [...refs] };
  }
  if (!lang) return { names: [], refs: [] };
  const stem = base.replace(JS_EXT, "");
  return {
    names: [`js:${stem}`, ...(stem === "index" ? [`js:${dirKey(dir)}`] : [])],
    refs: [...source.matchAll(/["'`](\.[^"'`\n]*)["'`]/g)].map(
      (m) => `js:${dirKey(path.posix.join(dir, m[1]!)).replace(JS_EXT, "")}`,
    ),
  };
}

/**
 * Reads the links of the given trees once; the returned function lists the files
 * whose findings a change to `changed` can alter, including the changed ones.
 */
export function affectedFiles(roots: string[], files: string[][]): (changed: Iterable<string>) => Set<string> {
  const byName = new Map<string, Set<string>>();
  const byRef = new Map<string, Set<string>>();
  const names = new Map<string, Set<string>>();
  const refs = new Map<string, Set<string>>();
  const put = (map: Map<string, Set<string>>, key: string, value: string) => {
    const set = map.get(key);
    if (set) set.add(value);
    else map.set(key, new Set([value]));
  };
  // Links from both trees: a removed import matters as much as an added one.
  roots.forEach((root, i) => {
    for (const rel of files[i]!) {
      const abs = path.join(root, rel);
      if (!langForPath(rel) || fs.statSync(abs).size > MAX_FILE_BYTES) continue;
      const l = links(rel, fs.readFileSync(abs, "utf8"));
      for (const n of l.names) {
        put(byName, n, rel);
        put(names, rel, n);
      }
      for (const r of l.refs) {
        put(byRef, r, rel);
        put(refs, rel, r);
      }
    }
  });
  const close = (start: Iterable<string>, from: Map<string, Set<string>>, to: Map<string, Set<string>>) => {
    const seen = new Set(start);
    const queue = [...seen];
    const done = new Set<string>();
    while (queue.length > 0) {
      for (const key of from.get(queue.pop()!) ?? []) {
        if (done.has(key)) continue;
        done.add(key);
        for (const next of to.get(key) ?? []) {
          if (!seen.has(next)) {
            seen.add(next);
            queue.push(next);
          }
        }
      }
    }
    return seen;
  };
  return (changed) => close(close(changed, names, byRef), refs, byName);
}
