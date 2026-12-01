import assert from "node:assert/strict";
import { test } from "node:test";
import { httpUrl } from "./validate.ts";

test("media URLs reject local paths (Baileys would read them from disk)", () => {
  for (const bad of ["/etc/passwd", "file:///etc/passwd", "./data/database.db", "ftp://x/y", "https://"]) {
    assert.equal(httpUrl.safeParse(bad).success, false, bad);
  }
  assert.equal(httpUrl.safeParse("https://example.com/a.jpg").success, true);
  assert.equal(httpUrl.safeParse("HTTP://example.com/a.pdf?x=1").success, true);
});
