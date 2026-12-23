/** scripts/desk-server.mjs: no token only when the Desk listens on this machine alone. */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { banner, plan } from "../../scripts/desk-server.mjs";

const SCRIPT = ["--turbopack", "-H", "127.0.0.1", "-p", "3333"];

describe("desk-server", () => {
  it("runs without a token on loopback addresses", () => {
    for (const extra of [[], ["-H", "localhost"], ["--hostname", "::1"], ["-p", "3334"]]) {
      const p = plan("dev", [...SCRIPT, ...extra], {});
      assert.equal(p.env.ZERODAY_UI_LOOPBACK, "1", extra.join(" "));
      assert.equal(p.env.ZERODAY_UI_TOKEN, undefined);
      assert.equal(banner(p), "");
    }
    assert.equal(plan("dev", [...SCRIPT, "-p", "3334"], {}).port, "3334");
  });

  it("makes a new token for every other address, however it is written", () => {
    const tokens = new Set<string | undefined>();
    for (const extra of [["-H", "0.0.0.0"], ["-H0.0.0.0"], ["-H=0.0.0.0"], ["--hostname=192.168.1.4"], ["--hostname", "::"], ["-H", "127.0.0.1.evil.example"], ["-H", ""]]) {
      const p = plan("start", [...SCRIPT.slice(1), ...extra], { ZERODAY_UI_LOOPBACK: "1" });
      assert.equal(p.env.ZERODAY_UI_LOOPBACK, undefined, extra.join(" "));
      assert.match(p.env.ZERODAY_UI_TOKEN ?? "", /^[0-9a-f]{48}$/, extra.join(" "));
      assert.ok(banner(p).includes(`/play?token=${p.env.ZERODAY_UI_TOKEN}`));
      tokens.add(p.env.ZERODAY_UI_TOKEN);
    }
    assert.equal(tokens.size, 7);
  });

  it("Docker always needs a token, also when the environment claims loopback", () => {
    const p = plan("standalone", [], { ZERODAY_UI_LOOPBACK: "1", HOSTNAME: "3f2a9c", ZERODAY_UI_TOKEN: "" });
    assert.equal(p.env.ZERODAY_UI_LOOPBACK, undefined);
    assert.match(p.env.ZERODAY_UI_TOKEN ?? "", /^[0-9a-f]{48}$/);
    assert.equal(p.env.HOSTNAME, "0.0.0.0");
  });

  it("keeps a token the user chose, and does not print it", () => {
    const p = plan("standalone", [], { ZERODAY_UI_TOKEN: "my-own-secret-token" });
    assert.equal(p.env.ZERODAY_UI_TOKEN, "my-own-secret-token");
    assert.doesNotMatch(banner(p), /my-own-secret-token/);
  });
});
