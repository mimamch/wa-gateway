import assert from "node:assert/strict";
import { test } from "node:test";
import { toJid } from "./jid.ts";

test("toJid", () => {
  assert.equal(toJid("+62 812-3456"), "628123456@s.whatsapp.net");
  assert.equal(toJid("628123@s.whatsapp.net"), "628123@s.whatsapp.net");
  assert.equal(toJid("123@lid"), "123@lid");
  assert.equal(toJid("120363012345", true), "120363012345@g.us");
  assert.equal(toJid("628123-1612345678", true), "628123-1612345678@g.us");
});
