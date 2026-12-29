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

test("inbox extras: poll votes, replies, locations, contact cards", async () => {
  const { createCipheriv, createHash, createHmac, randomBytes } = await import("node:crypto");
  const { proto } = await import("baileys");
  const { listMessages } = await import("../routes/inbox.ts");
  const jid = "628444@s.whatsapp.net";
  const me = { user: { id: "628999:5@s.whatsapp.net", lid: "999:5@lid" } };
  const sockMe = { ...(sock as object), ...me } as never;
  const secret = randomBytes(32);

  // same scheme as WhatsApp / Baileys' decryptPollVote, voter identified by LID
  const encryptVote = (option: string, creator: string, voter: string, pollId: string) => {
    const hmac = (key: Buffer, data: Buffer) => createHmac("sha256", key).update(data).digest();
    const sign = Buffer.concat([Buffer.from(pollId), Buffer.from(creator), Buffer.from(voter), Buffer.from("Poll Vote"), Buffer.from([1])]);
    const key = hmac(hmac(Buffer.alloc(32), secret), sign);
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, iv).setAAD(Buffer.from(`${pollId}\u0000${voter}`));
    const plain = proto.Message.PollVoteMessage.encode({ selectedOptions: [createHash("sha256").update(option).digest()] }).finish();
    return { encPayload: Buffer.concat([cipher.update(plain), cipher.final(), cipher.getAuthTag()]), encIv: iv };
  };

  const at = { messageTimestamp: now - 50 };
  await persistEvents(S, sockMe, {
    "messages.upsert": {
      type: "notify",
      messages: [
        // a real proto instance, like Baileys emits: its bytes are stored as base64
        proto.WebMessageInfo.fromObject(msg("poll1", { ...at, message: {
          pollCreationMessageV3: { name: "Kirim kapan?", options: [{ optionName: "Pagi" }, { optionName: "Sore" }], selectableOptionsCount: 1 },
          messageContextInfo: { messageSecret: secret },
        } }, { remoteJid: jid })),
        msg("vote1", { ...at, message: { pollUpdateMessage: {
          pollCreationMessageKey: { id: "poll1", remoteJid: jid, fromMe: false },
          vote: encryptVote("Sore", jid, "999@lid", "poll1"),
          senderTimestampMs: 1,
        } } }, { remoteJid: jid, fromMe: true }),
        msg("r1", { ...at, message: { extendedTextMessage: { text: "Sore aja", contextInfo: {
          stanzaId: "poll1", participant: jid, quotedMessage: { conversation: "stale copy" },
        } } } }, { remoteJid: jid, fromMe: true }),
        msg("loc1", { ...at, message: { locationMessage: { degreesLatitude: -6.2, degreesLongitude: 106.8, name: "Monas" } } }, { remoteJid: jid }),
        msg("vc1", { ...at, message: { contactMessage: {
          displayName: "Andi", vcard: "BEGIN:VCARD\nVERSION:3.0\nFN:Andi\nitem1.TEL;waid=628555:+62 855\nEND:VCARD",
        } } }, { remoteJid: jid }),
      ],
    },
  } as never);

  const rows = await listMessages(S, jid, { limit: 10 }, (id) => id);
  const byId = Object.fromEntries(rows.map((r) => [r.id, r]));
  assert.equal(byId.vote1, undefined, "votes are not shown as messages");
  assert.deepEqual(byId.poll1!.poll, { name: "Kirim kapan?", multiple: false, options: [{ name: "Pagi", votes: 0 }, { name: "Sore", votes: 1 }] });
  assert.deepEqual(byId.r1!.quoted, { id: "poll1", fromMe: false, sender: "Budi", preview: "📊 Poll · Kirim kapan?" });
  assert.deepEqual(byId.loc1!.location, { latitude: -6.2, longitude: 106.8, name: "Monas", address: null });
  assert.deepEqual(byId.vc1!.contacts, [{ name: "Andi", phones: ["+62 855"] }]);
});

test("chat list: filters, pinned first, archived apart, paging covers every chat once", async () => {
  const { listChats } = await import("../routes/inbox.ts");
  const S2 = "s2";
  // 7 chats, two of them in the same second; one group
  const jids = ["62801", "62802", "62803", "62804", "62805", "62806"].map((n) => `${n}@s.whatsapp.net`).concat("1203@g.us");
  const msgs = jids.map((j, i) =>
    msg(`c${i}`, { messageTimestamp: now - 1000 + (i === 3 ? 2 : i) * 10 }, { remoteJid: j, participant: j.endsWith("@g.us") ? "62899@s.whatsapp.net" : undefined }),
  );
  await persistEvents(S2, sock, { "messages.upsert": { type: "notify", messages: msgs } } as never);
  // phone pins 62801 and archives 62802; then 62804 is read elsewhere
  await persistEvents(S2, sock, { "chats.update": [{ id: jids[0], pinned: now }, { id: jids[1], archived: true }, { id: jids[3], unreadCount: 0 }] } as never);

  const all = (await listChats(S2, { limit: 50 })).chats.map((c) => c.jid);
  assert.equal(all[0], jids[0], "pinned chat first");
  assert.ok(!all.includes(jids[1]), "archived chat hidden from all");
  assert.equal(all.length, 6);
  assert.deepEqual((await listChats(S2, { filter: "archived" })).chats.map((c) => c.jid), [jids[1]]);
  assert.deepEqual((await listChats(S2, { filter: "groups" })).chats.map((c) => c.jid), ["1203@g.us"]);
  assert.ok(!(await listChats(S2, { filter: "unread" })).chats.some((c) => c.jid === jids[3]));

  const seen: string[] = [];
  let before: string | undefined;
  for (let i = 0; i < 10; i++) {
    const page = await listChats(S2, { limit: 2, before });
    seen.push(...page.chats.map((c) => c.jid));
    if (!page.next) break;
    before = page.next;
  }
  assert.deepEqual(seen.toSorted(), all.toSorted());

  // unpinned again from the phone
  await persistEvents(S2, sock, { "chats.update": [{ id: jids[0], pinned: null }] } as never);
  assert.equal((await listChats(S2, {})).chats.find((c) => c.jid === jids[0])?.pinned, false);
});

test("presence updates are forwarded under the phone-number chat", async () => {
  const { inboxEvents } = await import("./store.ts");
  const got: unknown[] = [];
  const on = (e: unknown) => got.push(e);
  inboxEvents.on("presence", on);
  await persistEvents(S, sock, { "presence.update": { id: "111@lid", presences: { "111@lid": { lastKnownPresence: "composing" } } } } as never);
  inboxEvents.off("presence", on);
  assert.deepEqual(got, [{ session: S, chat: PN, from: PN, state: "composing" }]);
});

test("calls become one timeline row that follows the call", async () => {
  const { persistCall } = await import("./store.ts");
  const S3 = "calls";
  const at = (s: number) => new Date((now + s) * 1000);
  const call = (id: string, status: string, s: number, over: Record<string, unknown> = {}) =>
    persistCall(S3, sock, { id, chatId: "111@lid", from: "111@lid", status, date: at(s), offline: false, ...over } as never);
  const row = (id: string) =>
    db.selectFrom("wa_messages").selectAll().where("session_id", "=", S3).where("id", "=", id).executeTakeFirstOrThrow();
  const unread = async () =>
    (await db.selectFrom("wa_chats").select("unread_count").where("session_id", "=", S3).where("jid", "=", PN).executeTakeFirstOrThrow())
      .unread_count;

  // answered on the phone: accept + terminate arrive together, the end of the talk never does
  const offer = await call("c1", "offer", 0);
  assert.deepEqual([offer?.status, offer?.chat, offer?.timestamp], ["offer", PN, now]);
  assert.equal((await row("c1")).text, "Incoming voice call");
  assert.equal(await call("c1", "ringing", 1), null, "noise ignored");
  await call("c1", "accept", 8);
  assert.equal(await call("c1", "terminate", 8), null, "says nothing new: no webhook");
  const answered = await row("c1");
  assert.deepEqual([answered.type, answered.text, answered.chat_jid, answered.timestamp], ["call", "Voice call · answered", PN, now]);
  assert.equal(await unread(), 0);

  // terminate first, marked as answered elsewhere: skipped, accept tells the story
  await call("c7", "offer", 50);
  assert.equal(await call("c7", "terminate", 58, { reason: "accepted_elsewhere" }), null);
  assert.deepEqual([(await row("c7")).text, await unread()], ["Incoming voice call", 0]);
  assert.equal((await call("c7", "accept", 58))?.status, "accept");
  assert.equal((await row("c7")).text, "Voice call · answered");

  // same without a reason: briefly "missed", then answered, and its unread is taken back
  await call("c2", "offer", 100);
  await call("c2", "terminate", 108);
  assert.deepEqual([(await row("c2")).text, await unread()], ["Missed voice call", 1]);
  await call("c2", "accept", 108);
  assert.deepEqual([(await row("c2")).text, await unread()], ["Voice call · answered", 0]);

  // missed video call: counts as unread, chat preview follows
  await call("c3", "offer", 200, { isVideo: true });
  await call("c3", "timeout", 230);
  const c = await db.selectFrom("wa_chats").selectAll().where("session_id", "=", S3).where("jid", "=", PN).executeTakeFirstOrThrow();
  assert.deepEqual([c.unread_count, c.last_message], [1, "Missed video call"]);

  // declined, terminate before or after: stays "Declined"
  await call("c4", "offer", 300);
  assert.equal((await call("c4", "reject", 302))?.status, "reject");
  assert.equal(await call("c4", "terminate", 302), null, "no duplicate webhook");
  assert.equal((await row("c4")).text, "Declined voice call");
  await call("c5", "offer", 400);
  await call("c5", "terminate", 402);
  await call("c5", "reject", 402);
  assert.equal((await row("c5")).text, "Declined voice call");

  // never saw the offer: still reported, and still lands in the timeline
  assert.equal((await call("c6", "terminate", 500))?.chat, PN);
  assert.equal((await row("c6")).text, "Missed voice call");
});

test("the phone's call log finishes calls with their outcome and duration", async () => {
  const { persistCall, persistCallLog } = await import("./store.ts");
  const { proto } = await import("baileys");
  const R = proto.CallLogRecord.CallResult;
  const S4 = "call-log";
  const log = (callId: string, over: Record<string, unknown> = {}, initial = false) =>
    persistCallLog(S4, sock, {
      record: { callId, callResult: R.CONNECTED, duration: 10, startTime: now, isIncoming: true, callCreatorJid: "111@lid", ...over },
      initial,
    } as never);
  const row = (id: string) =>
    db.selectFrom("wa_messages").selectAll().where("session_id", "=", S4).where("id", "=", id).executeTakeFirst();
  const unread = async () =>
    (await db.selectFrom("wa_chats").select("unread_count").where("session_id", "=", S4).where("jid", "=", PN).executeTakeFirstOrThrow())
      .unread_count;

  // incoming, answered on the phone: the live stanzas say "answered", the log adds the duration
  const live = (status: string) =>
    persistCall(S4, sock, { id: "in1", chatId: "111@lid", from: "111@lid", status, date: new Date(now * 1000), offline: false } as never);
  await live("offer");
  await live("terminate");
  await live("accept");
  const ended = await log("in1", { duration: 151 });
  assert.deepEqual([ended?.status, ended?.result, ended?.duration, ended?.chat], ["ended", "connected", 151, PN]);
  assert.equal((await row("in1"))?.text, "Voice call · 2:31");
  assert.equal(await unread(), 0);
  assert.equal(await log("in1"), null, "synced again");
  assert.equal(await live("terminate"), null, "late stanzas don't undo the log");
  assert.equal((await row("in1"))?.text, "Voice call · 2:31");

  // made from the phone: no stanzas at all, only the log
  const out = await log("out1", { isIncoming: false, callCreatorJid: "999@lid", participants: [{ userJid: "111@lid" }], isVideo: true });
  assert.deepEqual([out?.from_me, out?.chat, out?.is_video, out?.duration], [true, PN, true, 10]);
  assert.equal((await row("out1"))?.text, "Video call · 0:10");
  await log("out2", { isIncoming: false, participants: [{ userJid: "111@lid" }], callResult: R.CANCELLED });
  assert.equal((await row("out2"))?.text, "Cancelled voice call");

  // missed, only known from the log: counts as unread, no duration
  const missed = await log("in2", { callResult: R.MISSED });
  assert.deepEqual([missed?.result, missed?.duration, (await row("in2"))?.text, await unread()], ["missed", null, "Missed voice call", 1]);

  // still running, or the initial sync: no webhook (history lands in the timeline when recent enough)
  assert.equal(await log("on1", { callResult: R.ONGOING }), null);
  assert.equal(await row("on1"), undefined);
  assert.equal(await log("old1", { startTime: now - 400 * 86400 }, true), null);
  assert.equal(await row("old1"), undefined);
  assert.equal(await log("hist1", { callResult: R.MISSED }, true), null);
  assert.deepEqual([(await row("hist1"))?.text, await unread()], ["Missed voice call", 1], "history doesn't add unread");
});

