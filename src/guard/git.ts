/**
 * Git plumbing for `zeroday guard`: writes the "before" and "after" source
 * trees of a change into temporary folders. Nothing in the user's repository,
 * index or working tree is modified, and no code from it is executed.
 */

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { SOURCE_EXTENSIONS } from "../locate/rules/walk";

export class GuardError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GuardError";
  }
}

const REF = /^[A-Za-z0-9_.@^~/{}][A-Za-z0-9_.@^~/{}+-]*$/;
const ZERO_SHA = /^0{40,64}$/;

export interface GitRepo {
  top: string;
  git(args: string[], opts?: { env?: Record<string, string>; input?: string }): string;
}

export function openRepo(dir: string): GitRepo {
  const call = (cwd: string, args: string[], opts: { env?: Record<string, string>; input?: string } = {}) => {
    const r = spawnSync("git", args, {
      cwd,
      encoding: "utf8",
      maxBuffer: 512 * 1024 * 1024,
      // Never download LFS objects: they are binaries, not source.
      env: { ...process.env, GIT_LFS_SKIP_SMUDGE: "1", GIT_OPTIONAL_LOCKS: "0", ...opts.env },
      ...(opts.input !== undefined ? { input: opts.input } : {}),
    });
    if (r.error) throw new GuardError(`git is required: ${r.error.message}`);
    if (r.status !== 0) throw new GuardError(`git ${args[0]} failed: ${(r.stderr || "").trim().split("\n")[0]}`);
    return r.stdout;
  };
  let top: string;
  try {
    top = call(dir, ["rev-parse", "--show-toplevel"]).replace(/\r?\n$/, "");
  } catch (e) {
    throw new GuardError(`cannot use ${dir} as a git repository (${(e as Error).message})`);
  }
  return { top, git: (args, opts) => call(top, args, opts) };
}

const nul = (s: string) => s.split("\0").filter(Boolean);

/** Source files the rules read, plus go.mod (module name for cross-package calls). */
export function isSource(p: string): boolean {
  return SOURCE_EXTENSIONS.has(path.extname(p).toLowerCase());
}
const wanted = (p: string) => isSource(p) || path.basename(p) === "go.mod";

function commitOf(repo: GitRepo, ref: string): string | null {
  try {
    return repo.git(["rev-parse", "--verify", "--quiet", "--end-of-options", `${ref}^{commit}`]).trim() || null;
  } catch {
    return null;
  }
}

/**
 * The commit a change starts from: HEAD for staged / local changes, else the
 * merge base with `since`. null = no commit yet (everything is new).
 */
export function baseCommit(repo: GitRepo, since?: string): string | null {
  const head = commitOf(repo, "HEAD");
  if (since === undefined) return head;
  if (!head) throw new GuardError("the repository has no commit yet; run without --since");
  // GitHub sends an all-zero "before" for the first push of a branch.
  if (ZERO_SHA.test(since)) return commitOf(repo, "HEAD^") ?? null;
  if (!REF.test(since)) throw new GuardError(`--since ${since}: not a valid git ref (use a branch, tag or commit, e.g. origin/main)`);
  const start = commitOf(repo, since);
  let base = "";
  if (start) {
    try {
      base = repo.git(["merge-base", start, head]).trim();
    } catch {
      /* no common history: reported below */
    }
  }
  if (!base) {
    throw new GuardError(
      `--since ${since}: ${start ? "no common history with HEAD" : "ref not found"}. ` +
        "Fetch full history first (GitHub: actions/checkout with fetch-depth: 0 · GitLab: GIT_DEPTH: 0).",
    );
  }
  return base;
}

/** Write the source files of an index into `dest` (symbolic links become plain text files). */
function writeIndex(repo: GitRepo, dest: string, env?: Record<string, string>): void {
  const files = nul(repo.git(["ls-files", "-z"], { env })).filter(wanted);
  if (files.length === 0) return;
  repo.git(["-c", "core.symlinks=false", "checkout-index", "-q", "-z", "--stdin", `--prefix=${dest}${path.sep}`], {
    env,
    input: files.join("\0") + "\0",
  });
}

export function writeCommit(repo: GitRepo, commit: string, dest: string, scratch: string): void {
  const env = { GIT_INDEX_FILE: path.join(scratch, "base-index") };
  repo.git(["read-tree", commit], { env });
  writeIndex(repo, dest, env);
}

export function writeStaged(repo: GitRepo, dest: string): void {
  writeIndex(repo, dest);
}

/** Tracked and untracked (not ignored) files as they are on disk. Links are not followed. */
export function writeWorkingTree(repo: GitRepo, dest: string): void {
  const real = fs.realpathSync(repo.top);
  for (const rel of nul(repo.git(["ls-files", "-z", "--cached", "--others", "--exclude-standard"]))) {
    if (!wanted(rel)) continue;
    const from = path.join(repo.top, rel);
    try {
      if (!fs.lstatSync(from).isFile() || !fs.realpathSync(from).startsWith(real + path.sep)) continue;
    } catch {
      continue; // deleted in the working tree
    }
    const to = path.join(dest, rel);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(from, to);
  }
}

export interface Changes {
  /** Added or modified paths (new names). */
  changed: Set<string>;
  /** Deleted paths and old names of renamed ones. */
  gone: Set<string>;
  /** old path → new path */
  renamed: Map<string, string>;
  /** Any source file added, modified, renamed or deleted. */
  touchesSource: boolean;
}

export function changes(repo: GitRepo, base: string | null, staged: boolean): Changes {
  const from = base ?? repo.git(["hash-object", "-t", "tree", "--stdin"], { input: "" }).trim();
  const parts = nul(repo.git(["diff", "--no-ext-diff", "--name-status", "-M", "-z", ...(staged ? ["--cached"] : []), from, "--"]));
  const changed = new Set<string>();
  const renamed = new Map<string, string>();
  const gone = new Set<string>();
  let touchesSource = false;
  for (let i = 0; i < parts.length; ) {
    const status = parts[i++]!;
    const p = parts[i++]!;
    if (/^[RC]/.test(status)) {
      const to = parts[i++]!;
      if (status.startsWith("R")) {
        renamed.set(p, to);
        gone.add(p);
      }
      changed.add(to);
      touchesSource ||= wanted(p) || wanted(to);
    } else {
      if (status.startsWith("D")) gone.add(p);
      else changed.add(p);
      touchesSource ||= wanted(p);
    }
  }
  if (!staged) {
    for (const p of nul(repo.git(["ls-files", "-z", "--others", "--exclude-standard"]))) {
      changed.add(p);
      touchesSource ||= wanted(p);
    }
  }
  return { changed, gone, renamed, touchesSource };
}
