import assert from "node:assert/strict";
import { test } from "node:test";
import { clearFailures, lockedFor, recordFailure } from "./throttle.ts";

test("locks after 10 failures for the rest of the window", () => {
  const t = 1_000_000;
  for (let i = 0; i < 9; i++) recordFailure("a@x.io", t);
  assert.equal(lockedFor("a@x.io", t), 0);
  recordFailure("a@x.io", t);
  assert.equal(lockedFor("a@x.io", t + 60_000), 14 * 60_000);
  assert.equal(lockedFor("b@x.io", t), 0);
  assert.equal(lockedFor("a@x.io", t + 15 * 60_000), 0); // window over
  recordFailure("a@x.io", t + 15 * 60_000); // starts a fresh window
  assert.equal(lockedFor("a@x.io", t + 15 * 60_000), 0);
});

test("success clears the count", () => {
  for (let i = 0; i < 10; i++) recordFailure("c@x.io");
  assert.ok(lockedFor("c@x.io") > 0);
  clearFailures("c@x.io");
  assert.equal(lockedFor("c@x.io"), 0);
});
