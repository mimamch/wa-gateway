import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

// isolated SQLite db for this test (env is read at import time)
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "wag-store-"));
const { db, migrate } = await import("../db/index.ts");
const { persistEvents } = await import("./store.ts");
const { WAMessageStubType } = await import("baileys");
await migrate();

const S = "s1";
const now = Math.floor(Date.now() / 1000);
const sock = {
  signalRepository: {
    lidMapping: { getPNForLID: async (lid: string) => (lid === "111@lid" ? "628111:3@s.whatsapp.net" : null) },
  },
  groupMetadata: async () => ({ subject: "Grup Sales" }),
} as never;

const msg = (id: string, over: Record<string, unknown> = {}, key: Record<string, unknown> = {}) => ({
  key: { remoteJid: "111@lid", id, fromMe: false, ...key },
  message: { conversation: `text ${id}` },
  messageTimestamp: now,
  pushName: "Budi",
  ...over,
});
const chat = (jid: string) =>
  db.selectFrom("wa_chats").selectAll().where("session_id", "=", S).where("jid", "=", jid).executeTakeFirstOrThrow();
const message = (id: string) =>
  db.selectFrom("wa_messages").selectAll().where("session_id", "=", S).where("id", "=", id).executeTakeFirstOrThrow();
const PN = "628111@s.whatsapp.net";

test("inbox store", async () => {
  // LID sender is stored under its phone-number chat; duplicates don't double-count unread
  await persistEvents(S, sock, { "messages.upsert": { type: "notify", messages: [msg("m1")] } } as never);
  await persistEvents(S, sock, { "messages.upsert": { type: "notify", messages: [msg("m1")] } } as never);
  assert.equal((await chat(PN)).unread_count, 1);
  assert.equal((await chat(PN)).last_message, "text m1");
  const contact = await db.selectFrom("wa_contacts").selectAll().where("jid", "=", PN).executeTakeFirst();
  assert.equal(contact?.notify, "Budi");

  // own message sent through the API ("append"): not unread, status server, becomes the preview
  await persistEvents(S, sock, {
    "messages.upsert": { type: "append", messages: [msg("m2", {}, { fromMe: true, remoteJid: PN })] },
  } as never);
  assert.equal((await chat(PN)).unread_count, 1);
  assert.equal((await chat(PN)).last_message_from_me, 1);
  assert.equal((await message("m2")).status, "server");

  // receipts only move forward
  const key = { remoteJid: PN, id: "m2", fromMe: true };
  await persistEvents(S, sock, { "messages.update": [{ key, update: { status: 4 } }] } as never);
  await persistEvents(S, sock, { "messages.update": [{ key, update: { status: 3 } }] } as never);
  assert.equal((await message("m2")).status, "read");

  // reactions, edits, revokes
  await persistEvents(S, sock, {
    "messages.reaction": [{ key: { remoteJid: PN, id: "m1" }, reaction: { text: "👍", key: { fromMe: true } } }],
  } as never);
  assert.deepEqual(JSON.parse((await message("m1")).reactions!), { me: "👍" });
  await persistEvents(S, sock, {
    "messages.update": [{ key: { remoteJid: PN, id: "m1" }, update: { message: { editedMessage: { message: { conversation: "fixed" } } } } }],
  } as never);
  assert.equal((await message("m1")).text, "fixed");
  assert.equal((await message("m1")).edited, 1);
  await persistEvents(S, sock, {
    "messages.update": [{ key: { remoteJid: PN, id: "m2" }, update: { message: null, messageStubType: WAMessageStubType.REVOKE } }],
  } as never);
  assert.equal((await message("m2")).type, "revoked");

  // group: name from metadata, sender resolved through LID mapping
  await persistEvents(S, sock, {
    "messages.upsert": { type: "notify", messages: [msg("g1", {}, { remoteJid: "999@g.us", participant: "111@lid" })] },
  } as never);
  assert.equal((await chat("999@g.us")).name, "Grup Sales");
  assert.equal((await message("g1")).sender_jid, PN);

  // read on the phone resets unread
  await persistEvents(S, sock, { "chats.update": [{ id: PN, unreadCount: 0 }] } as never);
  assert.equal((await chat(PN)).unread_count, 0);

  // history: only messages inside HISTORY_SYNC_DAYS (default 7) are imported; chats without them are dropped
  await persistEvents(S, sock, {
    "messaging-history.set": {
      contacts: [{ id: "628222@s.whatsapp.net", name: "Sari (saved)" }],
      chats: [
        { id: "628222@s.whatsapp.net", unreadCount: 2, conversationTimestamp: now },
        { id: "628333@s.whatsapp.net", unreadCount: 5, conversationTimestamp: now - 30 * 86400 },
      ],
      messages: [
        msg("h1", { messageTimestamp: now - 3600 }, { remoteJid: "628222@s.whatsapp.net" }),
        msg("h-old", { messageTimestamp: now - 30 * 86400 }, { remoteJid: "628222@s.whatsapp.net" }),
      ],
    },
  } as never);
  assert.equal((await chat("628222@s.whatsapp.net")).unread_count, 2);
  assert.ok(await message("h1"));
  await assert.rejects(message("h-old"));
  await assert.rejects(chat("628333@s.whatsapp.net"));
});

test("history paging walks every message once, even within one second", async () => {
  const { listMessages } = await import("../routes/inbox.ts");
  const jid = "628333@s.whatsapp.net";
  const same = ["p1", "p2", "p3", "p4", "p5"].map((id) => msg(id, { messageTimestamp: now - 100 }, { remoteJid: jid }));
  await persistEvents(S, sock, { "messages.upsert": { type: "notify", messages: same } } as never);
  const seen: string[] = [];
  let before: string | undefined;
  for (let page = 0; page < 5; page++) {
    const rows = await listMessages(S, jid, { limit: 2, before }, (id) => id);
    seen.unshift(...rows.map((r) => r.id));
    if (rows.length < 2) break;
    before = rows[0]!.id;
  }
  assert.deepEqual(seen.toSorted(), ["p1", "p2", "p3", "p4", "p5"]);
  assert.equal(new Set(seen).size, 5);
});
