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
  /** unix seconds the call started (when the gateway first heard of it) */
  timestamp: number;
  /** seconds talked; only on `terminate` of an answered call */
  duration: number | null;
  /** happened while the gateway was offline */
  offline: boolean;
};
type CallStatus = "offer" | "accept" | "reject" | "timeout" | "terminate";
/** Kept in the row's `raw`, so a call that spans a restart still ends with the right text and duration. */
type CallState = { status: CallStatus; from: string; video: boolean; group: boolean; answeredAt: number | null };

// the rest (ringing, transport, …) is noise; the timeline only moves forward: offer → accept → an ending
const CALL_RANK: Record<string, number> = { offer: 0, accept: 1, reject: 2, timeout: 2, terminate: 2 };

const talkTime = (s: number) => new Date(s * 1000).toISOString().slice(s >= 3600 ? 11 : 14, 19).replace(/^0/, "");

const callText = (c: CallState, fromMe: boolean, duration: number | null) => {
  const kind = c.video ? "video call" : "voice call";
  if (c.status === "offer") return `${fromMe ? "Outgoing" : "Incoming"} ${kind}`;
  if (c.status === "accept") return `${c.video ? "Video" : "Voice"} call · in progress`;
  if (c.status === "reject") return `Declined ${kind}`;
  if (duration != null) return `${c.video ? "Video" : "Voice"} call · ${talkTime(duration)}`;
  return fromMe ? `Unanswered ${kind}` : `Missed ${kind}`;
};

/**
 * Keeps one inbox row per call (id = call id) that follows the call: incoming → in progress → "Voice call · 2:31"
 * or "Missed voice call". @returns what the `call` webhook sends (every status WhatsApp reports), null for noise.
 */
export const persistCall = async (session: string, sock: WASocket, c: WACallEvent): Promise<CallInfo | null> => {
  if (!(c.status in CALL_RANK)) return null;
  const status = c.status as CallStatus;
  const at = Math.floor(c.date.getTime() / 1000);
  const row = await db
    .selectFrom("wa_messages")
    .select(["chat_jid", "from_me", "timestamp", "raw"])
    .where("session_id", "=", session)
    .where("id", "=", c.id)
    .where("type", "=", "call")
    .executeTakeFirst();

  let chat: string, fromMe: boolean, ts: number, prev: CallState;
  if (row) {
    [chat, fromMe, ts] = [row.chat_jid, Boolean(row.from_me), row.timestamp];
    prev = (JSON.parse(row.raw) as { call: CallState }).call;
  } else {
    // normally the offer; anything else means we missed the start (offline, or a status WhatsApp never sent)
    const from = await canonicalJid(sock, c.from, c.callerPn);
    const me = [sock.user?.id, sock.user?.lid].filter((j): j is string => !!j).map(jidNormalizedUser);
    fromMe = me.includes(jidNormalizedUser(c.from));
    chat = c.groupJid ? jidNormalizedUser(c.groupJid) : fromMe ? await canonicalJid(sock, c.chatId) : from;
    ts = at;
    prev = { status, from, video: Boolean(c.isVideo), group: Boolean(c.isGroup), answeredAt: null };
  }
  const answeredAt = prev.answeredAt ?? (status === "accept" ? at : null);
  const duration = status === "terminate" && answeredAt != null ? Math.max(0, at - answeredAt) : null;

  // repeats and statuses after the call ended (terminate after reject) still go to webhooks, not to the timeline
  if (!row || CALL_RANK[status]! > CALL_RANK[prev.status]!) {
    const state: CallState = { ...prev, status, answeredAt };
    const text = callText(state, fromMe, duration);
    const raw = stringify({ key: { remoteJid: c.chatId, id: c.id, fromMe }, messageTimestamp: ts, call: state });
    await db
      .insertInto("wa_messages")
      .values({
        session_id: session,
        chat_jid: chat,
        id: c.id,
        from_me: fromMe ? 1 : 0,
        sender_jid: fromMe ? null : prev.from,
        sender_name: null,
        type: "call",
        text,
        media_kind: null,
        media_mime: null,
        media_name: null,
        status: null,
        reactions: null,
        edited: 0,
        timestamp: ts,
        raw,
      })
      .onConflict((oc) => oc.columns(["session_id", "chat_jid", "id"]).doUpdateSet({ text, raw }))
      .execute();
    const missed = !fromMe && (status === "timeout" || (status === "terminate" && duration == null));
    await touchChat(session, sock, chat, { ts, preview: text, fromMe, unread: missed ? 1 : 0 });
    inboxEvents.emit("change", { session, chat });
  }

  return {
    id: c.id,
    chat,
    from: prev.from,
    from_me: fromMe,
    is_video: prev.video,
    is_group: prev.group,
    status,
    timestamp: ts,
    duration,
    offline: c.offline,
  };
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
