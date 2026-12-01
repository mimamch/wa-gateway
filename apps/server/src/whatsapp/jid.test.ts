import assert from "node:assert/strict";
import { test } from "node:test";
import { isValidRecipient, toJid } from "./jid.ts";

test("toJid", () => {
  assert.equal(toJid("+62 812-3456"), "628123456@s.whatsapp.net");
  assert.equal(toJid("628123@s.whatsapp.net"), "628123@s.whatsapp.net");
  assert.equal(toJid("123@lid"), "123@lid");
  assert.equal(toJid("120363012345", true), "120363012345@g.us");
  assert.equal(toJid("628123-1612345678", true), "628123-1612345678@g.us");
  assert.equal(toJid("628123@c.us"), "628123@s.whatsapp.net");
});

test("isValidRecipient", () => {
  for (const ok of ["628123456789", "+62 812-3456-789", "(0062) 812 3456", "120363012345678901", "628123-1612345678",
    "628123@s.whatsapp.net", "628123:12@s.whatsapp.net", "628123@c.us", "120363012345678901@g.us", "123456@lid"]) {
    assert.ok(isValidRecipient(ok), ok);
  }
  for (const bad of ["", "abc", "john.doe", "@john", "62812abc", "1234", "628123@gmail.com", "x@s.whatsapp.net", "12".repeat(13)]) {
    assert.ok(!isValidRecipient(bad), bad);
  }
});
