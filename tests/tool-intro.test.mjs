import { test } from "node:test";
import assert from "node:assert/strict";
import { LONG_LEAD, splitLead } from "../src/lib/tool-intro.ts";
import { TOOL_PAGES } from "../src/lib/tool-pages.ts";

const long = "Paste your teams in seed order and get a bracket. Byes are added for you, and you can click winners forward to the final round, then share it as a picture for WhatsApp, a full screen for a TV, or a live page your players can follow.";

test("a page's own intro wins, and the lede goes below only when asked", () => {
  assert.deepEqual(splitLead(long, "Short.", true), { top: "Short.", below: long });
  assert.deepEqual(splitLead(long, "Short.", false), { top: "Short.", below: null });
});

test("a short lede stays whole in the header", () => {
  assert.deepEqual(splitLead("Make ID cards. Free.", undefined), { top: "Make ID cards. Free.", below: null });
});

test("a long lede: the first sentence above the tool, the whole lede below it", () => {
  assert.ok(long.length > LONG_LEAD);
  const r = splitLead(long);
  assert.equal(r.top, "Paste your teams in seed order and get a bracket.");
  assert.equal(r.below, long);
});

test("a long lede that is one sentence is not cut", () => {
  const one = "x".repeat(LONG_LEAD + 20);
  assert.deepEqual(splitLead(one), { top: one, below: null });
});

test("every tool page opens with at most about two lines above the tool", () => {
  for (const [slug, t] of Object.entries(TOOL_PAGES)) {
    const { top } = splitLead(t.lead, t.intro, t.leadBelow);
    assert.ok(top.length <= 260, `${slug}: ${top.length} characters above the tool`);
  }
});
