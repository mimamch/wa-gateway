import assert from "node:assert/strict";
import { test } from "node:test";
import { isNewer } from "./version.ts";

test("isNewer", () => {
  assert.equal(isNewer("5.2.0", "5.0.0"), true);
  assert.equal(isNewer("5.10.0", "5.9.9"), true);
  assert.equal(isNewer("6.0.0", "5.99.0"), true);
  assert.equal(isNewer("5.2.0", "5.2.0"), false);
  assert.equal(isNewer("5.1.9", "5.2.0"), false);
  assert.equal(isNewer("5.2.0", "5.2.0-next"), false);
});
