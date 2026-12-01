import assert from "node:assert/strict";
import { test } from "node:test";
import { hashPassword, verifyPassword } from "./crypto.ts";

test("password hash round-trips and rejects wrong/malformed input", async () => {
  const stored = await hashPassword("correct horse");
  assert.equal(await verifyPassword("correct horse", stored), true);
  assert.equal(await verifyPassword("wrong", stored), false);
  assert.equal(await verifyPassword("correct horse", "garbage"), false);
  assert.notEqual(await hashPassword("correct horse"), stored, "salted");
});
