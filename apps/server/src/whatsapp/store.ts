// Persists chats, messages and contacts from Baileys events for the inbox (Baileys 7 has no built-in store).
import { EventEmitter } from "node:events";
import {
  BufferJSON,
  decryptPollVote,
  jidNormalizedUser,
  updateMessageWithPollUpdate,
  WAMessageStubType,
  proto,
  type BaileysEventMap,
  type WACallEvent,
  type WAMessage,
  type WAMessageKey,
  type WASocket,
} from "baileys";
import { db } from "../db/index.ts";
import { env } from "../env.ts";
import { contentOf, mediaInfo, messageText, messageType, RECEIPT_STATUSES } from "./message-info.ts";

/** `chat: null` = many chats changed (history import). The dashboard listens via SSE. */
export const inboxEvents = new EventEmitter<{
  change: [{ session: string; chat: string | null }];
  /** someone is typing / recording / online in a chat (not stored) */
  presence: [{ session: string; chat: string; from: string; state: string }];
}>();

// Baileys' proto objects serialise bytes as base64 strings (their own toJSON); fromObject turns them back
// into Buffers so poll secrets, media keys etc. work after a round trip through the database.
export const parseRaw = (raw: string) => proto.WebMessageInfo.fromObject(JSON.parse(raw, BufferJSON.reviver)) as WAMessage;
const stringify = (value: unknown) => JSON.stringify(value, BufferJSON.replacer);

const ignored = (jid?: string | null) =>
  !jid || jid.endsWith("@broadcast") || jid.endsWith("@newsletter"); // status updates, broadcast lists, channels

/** Phone-number JID when known (so LID and PN chats with one person don't split), device suffix stripped. */
export const canonicalJid = async (sock: WASocket, jid: string, alt?: string | null) => {
  if (!jid.endsWith("@lid")) return jidNormalizedUser(jid);
  if (alt?.endsWith("@s.whatsapp.net")) return jidNormalizedUser(alt);
  const pn = await sock.signalRepository.lidMapping.getPNForLID(jid).catch(() => null);
  return jidNormalizedUser(pn ?? jid);
};

const PREVIEW: Record<string, string> = {
  image: "📷 Photo",
  video: "🎥 Video",
  audio: "🎤 Audio",
  document: "📄 Document",
  sticker: "Sticker",
  location: "📍 Location",
  liveLocation: "📍 Live location",
  contact: "👤 Contact",
  pollCreation: "📊 Poll",
  revoked: "🚫 Message deleted",
};
export const previewOf = (type: string, text: string | null) => (type === "text" ? text : PREVIEW[type] && text ? `${PREVIEW[type]} · ${text}` : PREVIEW[type] ?? text ?? "Message");

const upsertContact = async (session: string, jid: string, fields: { name?: string | null; notify?: string | null }) => {
  const set = Object.fromEntries(Object.entries(fields).filter(([, v]) => v)) as { name?: string; notify?: string };
  if (!Object.keys(set).length) return;
  await db
    .insertInto("wa_contacts")
    .values({ session_id: session, jid, name: set.name ?? null, notify: set.notify ?? null })
    .onConflict((oc) => oc.columns(["session_id", "jid"]).doUpdateSet(set))
    .execute();
};

const touchChat = async (
  session: string,
  sock: WASocket,
  jid: string,
  msg: { ts: number; preview: string | null; fromMe: boolean; unread: number },
) => {
  const chat = db.selectFrom("wa_chats").where("session_id", "=", session).where("jid", "=", jid);
  const existing = await chat.select("last_message_at").executeTakeFirst();
  if (!existing) {
    const name = jid.endsWith("@g.us") ? ((await sock.groupMetadata(jid).catch(() => null))?.subject ?? null) : null;
    await db
      .insertInto("wa_chats")
      .values({
        session_id: session,
        jid,
        name,
        unread_count: msg.unread,
        last_message_at: msg.ts,
        last_message: msg.preview,
        last_message_from_me: msg.fromMe ? 1 : 0,
        archived: 0,
        pinned: 0,
      })
      .onConflict((oc) => oc.columns(["session_id", "jid"]).doNothing())
      .execute();
    return;
  }
  const newer = msg.ts >= existing.last_message_at;
  await db
    .updateTable("wa_chats")
    .set((eb) => ({
      unread_count: eb("unread_count", "+", msg.unread),
      ...(newer && { last_message_at: msg.ts, last_message: msg.preview, last_message_from_me: msg.fromMe ? 1 : 0 }),
    }))
    .where("session_id", "=", session)
    .where("jid", "=", jid)
    .execute();
};

/** @returns the chat jid when a new message was stored */
const storeMessage = async (session: string, sock: WASocket, m: WAMessage, isNew: boolean) => {
  const remote = m.key.remoteJid;
  if (ignored(remote) || !m.key.id) return null;
  const type = messageType(m.message);
  // protocol (edits/revokes arrive as messages.update), reactions (messages.reaction), poll votes (applyPollVote),
  // key distribution, stubs, Baileys' own call notices (calls are stored by persistCall)
  if (["unknown", "protocol", "reaction", "pollUpdate", "encEventResponse", "senderKeyDistribution", "call"].includes(type)) return null;

  const chat = await canonicalJid(sock, remote!, m.key.remoteJidAlt);
  const fromMe = Boolean(m.key.fromMe);
  const sender = fromMe
    ? null
    : chat.endsWith("@g.us") && m.key.participant
      ? await canonicalJid(sock, m.key.participant, m.key.participantAlt)
      : chat;
  const media = mediaInfo(m.message);
  const text = messageText(m.message);
  const ts = Number(m.messageTimestamp ?? 0) || Math.floor(Date.now() / 1000);

  const result = await db
    .insertInto("wa_messages")
    .values({
      session_id: session,
      chat_jid: chat,
      id: m.key.id,
      from_me: fromMe ? 1 : 0,
      sender_jid: sender,
      sender_name: fromMe ? null : (m.pushName ?? null),
      type,
      text,
      media_kind: media?.kind ?? null,
      media_mime: media?.mimetype ?? null,
      media_name: media?.fileName ?? null,
      status: fromMe ? (RECEIPT_STATUSES[m.status ?? 2] ?? "server") : null,
      reactions: null,
      edited: 0,
      timestamp: ts,
      raw: stringify(m),
    })
    .onConflict((oc) => oc.columns(["session_id", "chat_jid", "id"]).doNothing())
    .executeTakeFirst();
  if (!Number(result.numInsertedOrUpdatedRows ?? 0)) return null; // already stored

  await touchChat(session, sock, chat, { ts, preview: previewOf(type, text), fromMe, unread: isNew && !fromMe ? 1 : 0 });
  if (sender && m.pushName && !chat.endsWith("@g.us")) await upsertContact(session, sender, { notify: m.pushName });
  return chat;
};

const messageRow = (session: string, chat: string, id: string) =>
  db.selectFrom("wa_messages").where("session_id", "=", session).where("chat_jid", "=", chat).where("id", "=", id);

const updateMessage = (session: string, chat: string, id: string, set: Partial<Record<string, unknown>>) =>
  db
    .updateTable("wa_messages")
    .set(set)
    .where("session_id", "=", session)
    .where("chat_jid", "=", chat)
    .where("id", "=", id)
    .execute();

const applyUpdates = async (session: string, sock: WASocket, updates: BaileysEventMap["messages.update"]) => {
  const changed = new Set<string>();
  for (const { key, update } of updates) {
    if (ignored(key.remoteJid) || !key.id) continue;
    const chat = await canonicalJid(sock, key.remoteJid!, key.remoteJidAlt);

    if (update.status != null) {
      const status = RECEIPT_STATUSES[update.status] ?? "error";
      const row = await messageRow(session, chat, key.id).select("status").executeTakeFirst();
      // receipts can arrive out of order: only move forward (delivered → read, never back)
      if (row && RECEIPT_STATUSES.indexOf(status) > RECEIPT_STATUSES.indexOf((row.status ?? "error") as never)) {
        await updateMessage(session, chat, key.id, { status });
        changed.add(chat);
      }
    }
    if (update.message === null && update.messageStubType === WAMessageStubType.REVOKE) {
      await updateMessage(session, chat, key.id, { type: "revoked", text: null, media_kind: null });
      changed.add(chat);
    }
    const edited = update.message?.editedMessage?.message;
    if (edited) {
      await updateMessage(session, chat, key.id, { text: messageText(edited), edited: 1 });
      changed.add(chat);
    }
  }
  return changed;
};

/**
 * Baileys 7 no longer decrypts poll votes itself, so we do: the vote is encrypted with the poll's
 * messageSecret and both the creator's and the voter's JID. Which form WhatsApp used (phone number or
 * LID) isn't known up front, so every pair is tried; a wrong pair just fails the GCM check.
 * @returns the poll's chat when a vote was recorded
 */
const applyPollVote = async (session: string, sock: WASocket, m: WAMessage) => {
  const vote = contentOf(m.message)?.pollUpdateMessage;
  const pollId = vote?.pollCreationMessageKey?.id;
  if (!vote?.vote || !pollId) return null;
  const row = await db
    .selectFrom("wa_messages")
    .select(["chat_jid", "raw"])
    .where("session_id", "=", session)
    .where("id", "=", pollId)
    .executeTakeFirst();
  if (!row) return null;
  const poll = parseRaw(row.raw);
  const pollEncKey = poll.message?.messageContextInfo?.messageSecret;
  if (!pollEncKey) return null;

  const me = [sock.user?.id, sock.user?.lid];
  const authors = (key: WAMessageKey) =>
    [...new Set((key.fromMe ? me : [key.participant, key.participantAlt, key.remoteJid, key.remoteJidAlt])
      .filter((j): j is string => !!j && !j.endsWith("@g.us"))
      .map(jidNormalizedUser))];

  for (const pollCreatorJid of authors(poll.key)) {
    for (const voterJid of authors(m.key)) {
      let decrypted;
      try {
        decrypted = decryptPollVote(vote.vote, { pollEncKey, pollCreatorJid, pollMsgId: pollId, voterJid });
      } catch {
        continue;
      }
      updateMessageWithPollUpdate(poll, {
        pollUpdateMessageKey: m.key,
        vote: decrypted,
        senderTimestampMs: Number(vote.senderTimestampMs?.toString() ?? 0),
      });
      await updateMessage(session, row.chat_jid, pollId, { raw: stringify(poll) });
      return row.chat_jid;
    }
  }
  return null;
};

const applyReactions = async (session: string, sock: WASocket, reactions: BaileysEventMap["messages.reaction"]) => {
  const changed = new Set<string>();
  for (const { key, reaction } of reactions) {
    if (ignored(key.remoteJid) || !key.id) continue;
    const chat = await canonicalJid(sock, key.remoteJid!, key.remoteJidAlt);
    const by = reaction.key?.fromMe
      ? "me"
      : await canonicalJid(sock, reaction.key?.participant || reaction.key?.remoteJid || "unknown");
    const row = await messageRow(session, chat, key.id).select("reactions").executeTakeFirst();
    if (!row) continue;
    const map: Record<string, string> = JSON.parse(row.reactions ?? "{}");
    if (reaction.text) map[by] = reaction.text;
    else delete map[by];
    await updateMessage(session, chat, key.id, { reactions: Object.keys(map).length ? JSON.stringify(map) : null });
    changed.add(chat);
  }
  return changed;
};

const contactJid = (c: { id?: string | null; phoneNumber?: string | null }) =>
  c.id?.endsWith("@lid") && c.phoneNumber ? jidNormalizedUser(c.phoneNumber) : c.id ? jidNormalizedUser(c.id) : null;

const importHistory = async (session: string, sock: WASocket, h: BaileysEventMap["messaging-history.set"]) => {
  const since = Math.floor(Date.now() / 1000) - env.HISTORY_SYNC_DAYS * 86400;
  for (const c of h.contacts) {
    const jid = contactJid(c);
    if (jid) await upsertContact(session, jid, { name: c.name, notify: c.notify });
  }
  // chats first so names and unread counts are known before their messages land
  for (const c of h.chats) {
    if (ignored(c.id) || Number(c.conversationTimestamp ?? 0) < since) continue;
    const jid = await canonicalJid(sock, c.id!, (c as proto.IConversation).pnJid);
    const name = c.name || (c as proto.IConversation).displayName || null;
    const state = { archived: c.archived ? 1 : 0, pinned: Number(c.pinned ?? 0) };
    await db
      .insertInto("wa_chats")
      .values({ session_id: session, jid, name, unread_count: c.unreadCount ?? 0, last_message_at: 0, last_message: null, last_message_from_me: 0, ...state })
      .onConflict((oc) => oc.columns(["session_id", "jid"]).doUpdateSet({ unread_count: c.unreadCount ?? 0, ...state, ...(name && { name }) }))
      .execute();
  }
  // ponytail: one INSERT per message; batch it if large first-time syncs feel slow
  for (const m of h.messages) {
    if (Number(m.messageTimestamp ?? 0) >= since) await storeMessage(session, sock, m, false);
  }
  // chats with no message inside the window stay empty: drop them
  await db.deleteFrom("wa_chats").where("session_id", "=", session).where("last_message_at", "=", 0).execute();
};

/** Called for every Baileys event batch, in order, before anything else reacts to it. */
export const persistEvents = async (session: string, sock: WASocket, ev: Partial<BaileysEventMap>) => {
  const changed = new Set<string | null>();
  const add = (chats: Iterable<string>) => [...chats].forEach((c) => changed.add(c));

  if (ev["messaging-history.set"] && env.HISTORY_SYNC_DAYS > 0) {
    await importHistory(session, sock, ev["messaging-history.set"]);
    changed.add(null);
  }
  for (const c of [...(ev["contacts.upsert"] ?? []), ...(ev["contacts.update"] ?? [])]) {
    const jid = contactJid(c);
    if (jid) await upsertContact(session, jid, { name: c.name, notify: c.notify });
  }
  const upsert = ev["messages.upsert"];
  for (const m of upsert?.messages ?? []) {
    const chat = (await storeMessage(session, sock, m, upsert!.type === "notify")) ?? (await applyPollVote(session, sock, m));
    if (chat) changed.add(chat);
  }
  if (ev["messages.update"]) add(await applyUpdates(session, sock, ev["messages.update"]));
  if (ev["messages.reaction"]) add(await applyReactions(session, sock, ev["messages.reaction"]));

  for (const u of [...(ev["chats.upsert"] ?? []), ...(ev["chats.update"] ?? [])]) {
    if (!u.id || ignored(u.id)) continue;
    const set: { unread_count?: number; archived?: number; pinned?: number } = {};
    // unreadCount 0 = read on another device; positive values are deltas we already count ourselves
    if (u.unreadCount === 0) set.unread_count = 0;
    if ("archived" in u && u.archived != null) set.archived = u.archived ? 1 : 0;
    if ("pinned" in u) set.pinned = Number(u.pinned ?? 0); // null = unpinned
    if (!Object.keys(set).length) continue;
    const jid = await canonicalJid(sock, u.id);
    await db.updateTable("wa_chats").set(set).where("session_id", "=", session).where("jid", "=", jid).execute();
    changed.add(jid);
  }

  for (const p of ev["presence.update"] ? [ev["presence.update"]] : []) {
    if (ignored(p.id)) continue;
    const chat = await canonicalJid(sock, p.id);
    for (const [participant, data] of Object.entries(p.presences)) {
      const from = await canonicalJid(sock, participant);
      inboxEvents.emit("presence", { session, chat, from, state: data.lastKnownPresence });
    }
  }
  for (const id of ev["chats.delete"] ?? []) {
    const jid = await canonicalJid(sock, id);
    await db.deleteFrom("wa_messages").where("session_id", "=", session).where("chat_jid", "=", jid).execute();
    await db.deleteFrom("wa_chats").where("session_id", "=", session).where("jid", "=", jid).execute();
    changed.add(jid);
  }
  const deleted = ev["messages.delete"];
  if (deleted && "keys" in deleted) {
    for (const key of deleted.keys) {
      if (ignored(key.remoteJid) || !key.id) continue;
      const jid = await canonicalJid(sock, key.remoteJid!, key.remoteJidAlt);
      await db.deleteFrom("wa_messages").where("session_id", "=", session).where("chat_jid", "=", jid).where("id", "=", key.id).execute();
      changed.add(jid);
    }
  }

  if (changed.has(null)) inboxEvents.emit("change", { session, chat: null });
  else for (const chat of changed) inboxEvents.emit("change", { session, chat });
};

/* ----------------------------------- calls ----------------------------------- */

export type CallInfo = {
  id: string;
  chat: string;
  from: string;
  from_me: boolean;
  is_video: boolean;
  is_group: boolean;
  status: CallStatus;
  /** on `ended`: WhatsApp's outcome (connected, missed, rejected, cancelled, …); otherwise null */
  result: string | null;
  /** on `ended` of an answered call: seconds talked; otherwise null */
  duration: number | null;
  /** unix seconds the call started */
  timestamp: number;
  /** happened while the gateway was offline */
  offline: boolean;
};
type CallStatus = "offer" | "accept" | "reject" | "timeout" | "terminate" | "ended";
/** Kept in the row's `raw`, so later statuses (and the call log) find what earlier ones learned. */
type CallState = { status: CallStatus; from: string; video: boolean; group: boolean; result: string | null; duration: number | null };

/** What the patched Baileys emits for the phone's call log (app-state sync), see patches/. */
export type CallLogEvent = { record: proto.ICallLogRecord; initial: boolean };

// Live call stanzas only tell a linked device how the ringing ended (answering on the phone sends accept +
// terminate reason=accepted_elsewhere together) and nothing when the talk ends; calls made from the phone send none.
// The phone's call log arrives after the call and is final: offer < missed < answered < declined < ended.
const CALL_RANK: Record<string, number> = { offer: 0, timeout: 1, terminate: 1, accept: 2, reject: 3, ended: 4 };
const ANSWERED = ["connected", "acceptedelsewhere"];

const talkTime = (s: number) => new Date(s * 1000).toISOString().slice(s >= 3600 ? 11 : 14, 19).replace(/^0/, "");

const callText = (c: CallState, fromMe: boolean) => {
  const kind = c.video ? "video call" : "voice call";
  const Kind = c.video ? "Video call" : "Voice call";
  const answered = c.status === "accept" || (c.status === "ended" && ANSWERED.includes(c.result ?? ""));
  if (c.status === "offer") return `${fromMe ? "Outgoing" : "Incoming"} ${kind}`;
  if (answered) return c.duration ? `${Kind} · ${talkTime(c.duration)}` : `${Kind} · answered`;
  if (c.status === "reject" || c.result === "rejected") return `Declined ${kind}`;
  if (fromMe && c.result === "cancelled") return `Cancelled ${kind}`;
  return fromMe ? `Unanswered ${kind}` : `Missed ${kind}`;
};
const isMissed = (c: CallState, fromMe: boolean) => !fromMe && callText(c, fromMe).startsWith("Missed");

const loadCall = (session: string, id: string) =>
  db
    .selectFrom("wa_messages")
    .select(["chat_jid", "from_me", "timestamp", "raw"])
    .where("session_id", "=", session)
    .where("id", "=", id)
    .where("type", "=", "call")
    .executeTakeFirst();

type CallRow = { id: string; remoteJid: string; chat: string; fromMe: boolean; ts: number };

/** Writes the call's timeline row and keeps the chat's preview and unread count in step. */
const saveCall = async (session: string, sock: WASocket, r: CallRow, prev: CallState | null, call: CallState, history: boolean) => {
  const text = callText(call, r.fromMe);
  const raw = stringify({ key: { remoteJid: r.remoteJid, id: r.id, fromMe: r.fromMe }, messageTimestamp: r.ts, call });
  await db
    .insertInto("wa_messages")
    .values({
      session_id: session,
      chat_jid: r.chat,
      id: r.id,
      from_me: r.fromMe ? 1 : 0,
      sender_jid: r.fromMe ? null : call.from,
      sender_name: null,
      type: "call",
      text,
      media_kind: null,
      media_mime: null,
      media_name: null,
      status: null,
      reactions: null,
      edited: 0,
      timestamp: r.ts,
      raw,
    })
    .onConflict((oc) => oc.columns(["session_id", "chat_jid", "id"]).doUpdateSet({ text, raw }))
    .execute();
  const unread = history ? 0 : Number(isMissed(call, r.fromMe)) - Number(!!prev && isMissed(prev, r.fromMe));
  await touchChat(session, sock, r.chat, { ts: r.ts, preview: text, fromMe: r.fromMe, unread: Math.max(unread, 0) });
  if (unread < 0) {
    // it looked missed (terminate came just before accept) but was answered: take back its unread
    await db
      .updateTable("wa_chats")
      .set((eb) => ({ unread_count: eb("unread_count", "-", 1) }))
      .where("session_id", "=", session)
      .where("jid", "=", r.chat)
      .where("unread_count", ">", 0)
      .execute();
  }
  inboxEvents.emit("change", { session, chat: r.chat });
};

const callInfo = (r: CallRow, call: CallState, offline: boolean): CallInfo => ({
  id: r.id,
  chat: r.chat,
  from: call.from,
  from_me: r.fromMe,
  is_video: call.video,
  is_group: call.group,
  status: call.status,
  result: call.result,
  duration: call.duration,
  timestamp: r.ts,
  offline,
});

/**
 * Live call stanzas: one inbox row per call (id = call id), incoming → answered / declined / missed.
 * @returns the `call` webhook when the call's state changed; null for noise, repeats and redundant stanzas.
 */
export const persistCall = async (session: string, sock: WASocket, c: WACallEvent): Promise<CallInfo | null> => {
  if (!(c.status in CALL_RANK)) return null;
  const status = c.status as CallStatus;
  // answered/declined on the phone also ends the ringing here (terminate reason=accepted_elsewhere, …); the
  // accept/reject that comes with it says what happened, so only a plain terminate (caller hung up) counts
  const reason = (c as WACallEvent & { reason?: string }).reason; // added by our Baileys patch
  if (status === "terminate" && reason?.endsWith("_elsewhere")) return null;
  const row = await loadCall(session, c.id);
  let r: CallRow, prev: CallState | null, call: CallState;
  if (row) {
    r = { id: c.id, remoteJid: c.chatId, chat: row.chat_jid, fromMe: Boolean(row.from_me), ts: row.timestamp };
    prev = (JSON.parse(row.raw) as { call: CallState }).call;
    call = { ...prev, status };
  } else {
    // normally the offer; anything else means we missed the start (offline, or a status WhatsApp never sent)
    const from = await canonicalJid(sock, c.from, c.callerPn);
    const me = [sock.user?.id, sock.user?.lid].filter((j): j is string => !!j).map(jidNormalizedUser);
    const fromMe = me.includes(jidNormalizedUser(c.from));
    const chat = c.groupJid ? jidNormalizedUser(c.groupJid) : fromMe ? await canonicalJid(sock, c.chatId) : from;
    r = { id: c.id, remoteJid: c.chatId, chat, fromMe, ts: Math.floor(c.date.getTime() / 1000) };
    prev = null;
    call = { status, from, video: Boolean(c.isVideo), group: Boolean(c.isGroup), result: null, duration: null };
  }
  // repeats and less telling statuses (terminate after reject, anything after the call log) change nothing
  if (prev && CALL_RANK[status]! <= CALL_RANK[prev.status]!) return null;
  await saveCall(session, sock, r, prev, call, false);
  return callInfo(r, { ...call, result: null, duration: null }, c.offline);
};

/**
 * The phone's call log, synced after every call (also ones made from the phone, which send no call stanzas):
 * the final word on a call, with its outcome and duration. @returns the `ended` webhook, null for repeats,
 * calls still running and the initial sync (history only goes to the timeline).
 */
export const persistCallLog = async (session: string, sock: WASocket, { record: l, initial }: CallLogEvent): Promise<CallInfo | null> => {
  const result = l.callResult != null ? (proto.CallLogRecord.CallResult[l.callResult]?.toLowerCase() ?? null) : null;
  if (!l.callId || result === "ongoing" || result === "upcoming") return null;
  const ts = Number(l.startTime?.toString() ?? 0);
  if (initial && (env.HISTORY_SYNC_DAYS <= 0 || ts < Date.now() / 1000 - env.HISTORY_SYNC_DAYS * 86400)) return null;
  const duration = ANSWERED.includes(result ?? "") ? Number(l.duration?.toString() ?? 0) : null;

  const row = await loadCall(session, l.callId);
  let r: CallRow, call: CallState;
  const prev = row ? (JSON.parse(row.raw) as { call: CallState }).call : null;
  if (prev?.status === "ended") return null; // synced again
  if (row) {
    r = { id: l.callId, remoteJid: row.chat_jid, chat: row.chat_jid, fromMe: Boolean(row.from_me), ts: row.timestamp };
    call = { ...prev!, status: "ended", result, duration };
  } else {
    const fromMe = !l.isIncoming;
    const peer = l.isIncoming ? l.callCreatorJid : l.participants?.[0]?.userJid;
    if (!l.groupJid && !peer) return null;
    const chat = l.groupJid ? jidNormalizedUser(l.groupJid) : await canonicalJid(sock, peer!);
    const from = fromMe ? jidNormalizedUser(sock.user?.id ?? "") : await canonicalJid(sock, l.callCreatorJid ?? peer!);
    r = { id: l.callId, remoteJid: chat, chat, fromMe, ts };
    call = { status: "ended", from, video: Boolean(l.isVideo), group: Boolean(l.groupJid), result, duration };
  }
  await saveCall(session, sock, r, prev, call, initial);
  return initial ? null : callInfo(r, call, false);
};

/** Baileys `getMessage`: lets it re-send / decrypt retries and polls from what we stored. */
export const getStoredMessage = (session: string) => async (key: WAMessageKey) => {
  if (!key.id) return undefined;
  const row = await db
    .selectFrom("wa_messages")
    .select("raw")
    .where("session_id", "=", session)
    .where("id", "=", key.id)
    .executeTakeFirst();
  return row ? (parseRaw(row.raw).message ?? undefined) : undefined;
};

export const deleteInboxData = async (session: string) => {
  for (const table of ["wa_messages", "wa_chats", "wa_contacts"] as const) {
    await db.deleteFrom(table).where("session_id", "=", session).execute();
  }
};
