import assert from "node:assert/strict";
import fs from "node:fs";
import { describe, it } from "node:test";
import { type Case, hits, render, type Results, wordRank } from "../../bench/kernel/score.ts";

const cases = (JSON.parse(fs.readFileSync(new URL("../../bench/kernel/manifest.json", import.meta.url), "utf8")) as { entries: Case[] }).entries;
const one = [{ ...cases[0]!, cve: "X", file: "d/b.c", functions: ["f"], description: "fix f" }];
const run = (arm: string, sample: number, files: string[], unfinished = false) => ({ cve: "X", arm, sample, files, seconds: 1, toolCalls: 1, unfinished });

describe("kernel benchmark", () => {
  it("has 24 distinct fixed CVEs, each in a folder of its own, fixed after the model's training data", () => {
    assert.equal(cases.length, 24);
    assert.equal(new Set(cases.map((c) => c.cve)).size, 24);
    assert.equal(new Set(cases.map((c) => c.scope)).size, 24);
    for (const c of cases as Array<Case & { fixDate: string }>) {
      assert.match(c.parentCommit, /^[0-9a-f]{40}$/);
      assert.equal(c.file.slice(0, c.file.lastIndexOf("/")), c.scope);
      assert.ok(c.fixDate > "2025-04-10", c.cve);
    }
  });

  it("counts a run without an answer as a miss, and the order Antares gave", () => {
    const r: Results = { date: "", model: null, samples: 3, baselines: [{ cve: "X", files: 10, words: ["d/a.c", "d/b.c"], largest: ["d/b.c"] }], runs: [run("cwe", 0, ["d/b.c"]), run("cwe", 1, ["d/a.c", "d/b.c"])] };
    assert.deepEqual(["cwe", "described", "words", "chance", "largest"].map((a) => [hits(one, r, a, 1)[0], hits(one, r, a, 3)[0]]), [[1 / 3, 2 / 3], [0, 0], [0, 1], [0.1, 0.3], [1, 1]]);
    assert.match(render(one, r, "text"), /2 of 6 reviews ran; 0 broke off/);
  });

  it("text search ranks by the description's rare words, not its common ones", () => {
    const text: Record<string, string> = { "a.c": "fix the net net net net", "b.c": "net frob_widget", "c.c": "nothing" };
    assert.deepEqual(wordRank("net: fix leak in frob_widget()", Object.keys(text), (f) => text[f]!), ["b.c", "a.c"]);
  });
});
