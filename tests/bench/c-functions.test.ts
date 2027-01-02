/** The C function finder that decides which kernel fixes qualify for the benchmark. */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  blankCNoise,
  enclosingCFunction,
  extractCFunctions,
  isCPath,
} from "../../bench/kernel/c-functions.ts";

const SAMPLE = `// SPDX-License-Identifier: GPL-2.0
#include <linux/module.h>
#define WRAP(x) \\
	do { x; } while (0)

static const struct file_operations demo_fops = {
	.owner = THIS_MODULE,
};

struct demo { int a; };
static int demo_proto(int a);

/* a comment with { braces } */
static int __init demo_init(void)
{
	const char *s = "}{";
	char c = '{';

	if (s[0] == c) {
		return 1;
	}
	return 0;
}

SYSCALL_DEFINE2(demo_call, int, a, int, b)
{
	return a + b;
}

static void demo_lock(struct demo *d) __acquires(&d->lock)
{
#ifdef CONFIG_DEMO
	if (d->a) {
#else
	if (!d->a) {
#endif
		d->a++;
	}
}

static int
demo_split_signature(struct demo *d,
		     int flags)
{
	return flags;
}
`;

describe("extractCFunctions", () => {
  const fns = extractCFunctions(SAMPLE);

  it("finds top-level definitions in order, skipping initializers, structs and prototypes", () => {
    assert.deepEqual(
      fns.map((f) => f.name),
      ["demo_init", "demo_call", "demo_lock", "demo_split_signature"],
    );
  });

  it("gives 1-based spans from signature to closing brace", () => {
    const lines = SAMPLE.split("\n");
    const init = fns.find((f) => f.name === "demo_init")!;
    assert.match(lines[init.startLine - 1]!, /demo_init\(void\)/);
    assert.equal(lines[init.endLine - 1], "}");
    const split = fns.find((f) => f.name === "demo_split_signature")!;
    assert.equal(lines[split.startLine - 1], "static int");
  });

  it("keeps braces balanced across #ifdef / #else branches", () => {
    const lock = fns.find((f) => f.name === "demo_lock")!;
    assert.equal(SAMPLE.split("\n")[lock.endLine - 1], "}");
    assert.ok(fns.some((f) => f.name === "demo_split_signature"));
  });

  it("blanks comments, literals and directives without moving lines", () => {
    const blanked = blankCNoise(SAMPLE);
    assert.equal(blanked.length, SAMPLE.length);
    assert.equal(blanked.split("\n").length, SAMPLE.split("\n").length);
    assert.ok(!blanked.includes("braces"));
    assert.ok(!blanked.includes("#include"));
  });

  it("maps a line to its enclosing function", () => {
    const line = SAMPLE.split("\n").findIndex((l) => l.includes("return a + b")) + 1;
    assert.equal(enclosingCFunction(fns, line)?.name, "demo_call");
    assert.equal(enclosingCFunction(fns, 1), undefined);
  });

  it("returns nothing for empty or non-function input", () => {
    assert.deepEqual(extractCFunctions(""), []);
    assert.deepEqual(extractCFunctions("int x = 1;\nstruct s { int a; };\n"), []);
  });
});

describe("C paths", () => {
  it("isCPath accepts .c / .h only", () => {
    assert.ok(isCPath("net/sched/act_api.c"));
    assert.ok(isCPath("include/linux/skbuff.h"));
    assert.ok(!isCPath("src/app.ts"));
    assert.ok(!isCPath("lib/foo.cc"));
  });
});
