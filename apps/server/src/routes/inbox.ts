// Dashboard inbox API (mounted under /rest/inbox, any logged-in user).
import {
  downloadMediaMessage,
  jidNormalizedUser,
  WAMessageStubType,
  type AnyMessageContent,
  type BaileysEventMap,
  type MiscMessageGenerationOptions,
} from "baileys";
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { HTTPException } from "hono/http-exception";
import { streamSSE } from "hono/streaming";
import { z } from "zod";
import { requireSessionAccess, sessionScope, type AuthEnv } from "../auth/index.ts";
import { db } from "../db/index.ts";
import { env } from "../env.ts";
import { readFile, saveFile } from "../storage.ts";
import { getConnectedSocket, getSession, logger, waEvents } from "../whatsapp/manager.ts";
import { toJid } from "../whatsapp/jid.ts";
import { extensionFor, messageExtra, messageText, messageType } from "../whatsapp/message-info.ts";
import { canonicalJid, inboxEvents, parseRaw, persistEvents, previewOf } from "../whatsapp/store.ts";
import { validate } from "./validate.ts";

const phoneOf = (jid: string) => (jid.endsWith("@s.whatsapp.net") ? `+${jid.split("@")[0]}` : jid.split("@")[0]!);
const safeName = (s: string) => s.replace(/[^\w.-]/g, "_");

// outside media/ on purpose: /media/* is public, inbox media needs a dashboard login.
// Named by message id only, so a file uploaded from the inbox can be cached before its message row exists.
const mediaKey = (session: string, id: string) => `inbox-media/${safeName(session)}/${safeName(id)}`;
// a failed cache write only costs a re-download later; never fail the request over it
const cacheMedia = (key: string, data: Uint8Array) =>
  saveFile(key, data).catch((error) => console.error(`caching ${key} failed`, error));

const MAX_UPLOAD = 64 * 1024 * 1024; // WhatsApp's own limits are 16 MB (photo/video) to 2 GB (document)

/** How an uploaded file is sent: as a photo/video/audio bubble when WhatsApp can show it, else a document. */
const outgoingKind = (mime: string) =>
  /^image\/(jpeg|png|webp)$/i.test(mime)
    ? "image"
    : /^video\/(mp4|3gpp)$/i.test(mime)
      ? "video"
      : /^audio\//i.test(mime)
        ? "audio"
        : "document";

/** Media types a browser may render inline; everything else is downloaded, never rendered on our origin. */
const INLINE_MIME = /^(image\/(jpeg|png|webp|gif)|video\/(mp4|3gpp|webm)|audio\/[\w.+-]+)(;.*)?$/i;

const contactNames = async (session: string, jids: string[]) => {
  if (!jids.length) return new Map<string, string>();
  const rows = await db
    .selectFrom("wa_contacts")
    .select(["jid", "name", "notify"])
    .where("session_id", "=", session)
    .where("jid", "in", jids)
    .execute();
  return new Map(rows.filter((r) => r.name || r.notify).map((r) => [r.jid, (r.name || r.notify)!]));
};

export const CHAT_FILTERS = ["all", "unread", "groups", "archived"] as const;
type ChatQuery = { q?: string; filter?: (typeof CHAT_FILTERS)[number]; limit?: number; before?: string };
type MessageQuery = { limit: number; before?: string };

const chatColumns = [
  "ch.jid",
  "ch.name",
  "ch.unread_count",
  "ch.last_message_at",
  "ch.last_message",
  "ch.last_message_from_me",
  "ch.archived",
  "ch.pinned",
  "ct.name as contact_name",
  "ct.notify",
] as const;

const chatsQuery = (session: string) =>
  db
    .selectFrom("wa_chats as ch")
    .leftJoin("wa_contacts as ct", (j) => j.onRef("ct.session_id", "=", "ch.session_id").onRef("ct.jid", "=", "ch.jid"))
    .select(chatColumns)
    .where("ch.session_id", "=", session);

type ChatRow = Awaited<ReturnType<ReturnType<typeof chatsQuery>["executeTakeFirstOrThrow"]>>;

const chatView = (r: ChatRow) => ({
  jid: r.jid,
  name: r.contact_name || r.name || r.notify || phoneOf(r.jid),
  phone: r.jid.endsWith("@s.whatsapp.net") ? phoneOf(r.jid) : null,
  isGroup: r.jid.endsWith("@g.us"),
  unread: r.unread_count,
  lastMessage: r.last_message,
  lastMessageFromMe: Boolean(r.last_message_from_me),
  lastMessageAt: r.last_message_at,
  archived: Boolean(r.archived),
  pinned: r.pinned > 0,
});

/** Cursor = "<last_message_at>:<jid>" of the last chat on the previous page. */
const chatCursor = (c: { lastMessageAt: number; jid: string }) => `${c.lastMessageAt}:${c.jid}`;

/**
 * Most recent first. Archived chats only show under the "archived" filter, like on the phone.
 * Pinned chats come first on the first page; the rest is paged by (last_message_at, jid).
 */
export const listChats = async (session: string, { q, filter = "all", limit = 50, before }: ChatQuery) => {
  let query = chatsQuery(session).where("ch.archived", "=", filter === "archived" ? 1 : 0);
  if (filter === "unread") query = query.where("ch.unread_count", ">", 0);
  if (filter === "groups") query = query.where("ch.jid", "like", "%@g.us");
  if (q) {
    const like = `%${q.toLowerCase()}%`;
    query = query.where((eb) =>
      eb.or((["ch.name", "ct.name", "ct.notify", "ch.jid"] as const).map((col) => eb(eb.fn("lower", [col]), "like", like))),
    );
  }

  const pinned = !before && filter !== "archived"
    ? await query.where("ch.pinned", ">", 0).orderBy("ch.pinned", "desc").execute()
    : [];
  let rest = query.where("ch.pinned", "=", 0).orderBy("ch.last_message_at", "desc").orderBy("ch.jid", "desc").limit(limit);
  if (before) {
    const cut = before.indexOf(":");
    const ts = Number(before.slice(0, cut));
    const jid = before.slice(cut + 1);
    if (cut < 1 || !Number.isFinite(ts)) throw new HTTPException(400, { message: "Invalid 'before' cursor" });
    rest = rest.where((eb) =>
      eb.or([eb("ch.last_message_at", "<", ts), eb.and([eb("ch.last_message_at", "=", ts), eb("ch.jid", "<", jid)])]),
    );
  }
  const page = (await rest.execute()).map(chatView);
  return {
    chats: [...pinned.map(chatView), ...page],
    next: page.length === limit ? chatCursor(page.at(-1)!) : null,
  };
};

/** One chat, also for numbers you haven't talked to yet (new chat). */
export const getChat = async (session: string, jid: string) => {
  const row = await chatsQuery(session).where("ch.jid", "=", jid).executeTakeFirst();
  if (row) return chatView(row);
  const [contact] = [...(await contactNames(session, [jid])).values()];
  return {
    jid,
    name: contact || phoneOf(jid),
    phone: jid.endsWith("@s.whatsapp.net") ? phoneOf(jid) : null,
    isGroup: jid.endsWith("@g.us"),
    unread: 0,
    lastMessage: null,
    lastMessageFromMe: false,
    lastMessageAt: 0,
    archived: false,
    pinned: false,
  };
};

/** Newest `limit` messages (optionally older than message `before`), returned oldest first. */
export const listMessages = async (
  session: string,
  jid: string,
  { limit, before }: MessageQuery,
  mediaUrl: (id: string) => string,
) => {
  let query = db
    .selectFrom("wa_messages")
    .select([
      "id",
      "from_me",
      "sender_jid",
      "sender_name",
      "type",
      "text",
      "media_kind",
      "media_mime",
      "media_name",
      "status",
      "reactions",
      "edited",
      "timestamp",
      "raw",
    ])
    .where("session_id", "=", session)
    .where("chat_jid", "=", jid)
    .orderBy("timestamp", "desc")
    .orderBy("id", "desc")
    .limit(limit);
  if (before) {
    const cursor = await db
      .selectFrom("wa_messages")
      .select("timestamp")
      .where("session_id", "=", session)
      .where("chat_jid", "=", jid)
      .where("id", "=", before)
      .executeTakeFirst();
    if (!cursor) throw new HTTPException(400, { message: `Message '${before}' not found in this chat` });
    // (timestamp, id) cursor: several messages can share one second
    query = query.where((eb) =>
      eb.or([eb("timestamp", "<", cursor.timestamp), eb.and([eb("timestamp", "=", cursor.timestamp), eb("id", "<", before)])]),
    );
  }
  const rows = (await query.execute()).reverse();
  const extras = rows.map((r) => messageExtra(parseRaw(r.raw)));

  // replies: show the quoted message as stored (it may have been edited or deleted since), else as quoted
  const quotedIds = [...new Set(extras.map((e) => e.quoted?.id).filter((id): id is string => !!id))];
  const quotedRows = new Map(
    (quotedIds.length
      ? await db
          .selectFrom("wa_messages")
          .select(["id", "from_me", "sender_jid", "sender_name", "type", "text"])
          .where("session_id", "=", session)
          .where("chat_jid", "=", jid)
          .where("id", "in", quotedIds)
          .execute()
      : []
    ).map((q) => [q.id, q]),
  );
  const sock = getSession(session)?.sock;
  const user = sock?.user;
  const me = [user?.id, user?.lid].filter((j): j is string => !!j).map(jidNormalizedUser);
  // mentions are often LIDs; contacts are stored under the phone-number JID
  const mentioned = new Map(
    await Promise.all(
      [...new Set(extras.flatMap((e) => e.mentions))].map(
        async (j) => [j, sock ? await canonicalJid(sock, j) : jidNormalizedUser(j)] as const,
      ),
    ),
  );
  const jids = [
    ...mentioned.values(),
    ...rows.map((r) => r.sender_jid),
    ...[...quotedRows.values()].map((q) => q.sender_jid),
    ...extras.map((e) => e.quoted?.participant && jidNormalizedUser(e.quoted.participant)),
  ];
  const names = await contactNames(session, [...new Set(jids.filter((j): j is string => !!j))]);
  const nameOf = (j: string, pushName?: string | null) => names.get(j) || pushName || phoneOf(j);

  const quoteOf = (q: NonNullable<(typeof extras)[number]["quoted"]>) => {
    const row = quotedRows.get(q.id);
    if (row) {
      return {
        id: q.id,
        fromMe: Boolean(row.from_me),
        sender: row.from_me || !row.sender_jid ? null : nameOf(row.sender_jid, row.sender_name),
        preview: previewOf(row.type, row.text),
      };
    }
    const author = q.participant ? jidNormalizedUser(q.participant) : null;
    const fromMe = !!author && me.includes(author);
    return {
      id: q.id,
      fromMe,
      sender: fromMe || !author ? null : nameOf(author),
      preview: previewOf(messageType(q.message), messageText(q.message)),
    };
  };

  return rows.map((r, i) => ({
    id: r.id,
    fromMe: Boolean(r.from_me),
    sender: r.sender_jid ? { jid: r.sender_jid, name: names.get(r.sender_jid) || r.sender_name || phoneOf(r.sender_jid) } : null,
    type: r.type,
    text: r.text,
    media: r.media_kind ? { kind: r.media_kind, mime: r.media_mime, name: r.media_name, url: mediaUrl(r.id) } : null,
    status: r.status,
    reactions: r.reactions ? (JSON.parse(r.reactions) as Record<string, string>) : {},
    edited: Boolean(r.edited),
    timestamp: r.timestamp,
    // the text reads "@<user part of the JID>"; the bubble swaps that for the name
    mentions: Object.fromEntries(
      extras[i]!.mentions.map((j) => {
        const pn = mentioned.get(j)!;
        return [j.split("@")[0]!.split(":")[0]!, me.includes(pn) || me.includes(jidNormalizedUser(j)) ? user?.name || "You" : nameOf(pn)];
      }),
    ),
    quoted: extras[i]!.quoted ? quoteOf(extras[i]!.quoted!) : null,
    location: extras[i]!.location,
    contacts: extras[i]!.contacts,
    poll: extras[i]!.poll,
  }));
};

const mediaUrl = (session: string, jid: string) => (id: string) =>
  `/rest/inbox/${encodeURIComponent(session)}/media/${encodeURIComponent(jid)}/${encodeURIComponent(id)}`;

/** Contact about text / group members (both need a connected session), plus shared media. */
const chatInfo = async (session: string, jid: string) => {
  const chat = await getChat(session, jid);
  const live = getSession(session);
  const sock = live?.status === "connected" ? live.sock : null;
  const me = [sock?.user?.id, sock?.user?.lid].filter((j): j is string => !!j).map(jidNormalizedUser);

  const [about, meta] = await Promise.all([
    !chat.isGroup && sock
      ? sock
          .fetchStatus(jid)
          .then((r) => (r?.[0]?.status as { status?: string } | undefined)?.status || null)
          .catch(() => null)
      : null,
    chat.isGroup && sock ? sock.groupMetadata(jid).catch(() => null) : null,
  ]);

  let group = null;
  if (meta) {
    const members = meta.participants.map((p) => ({
      jid: jidNormalizedUser(p.id.endsWith("@lid") && p.phoneNumber ? p.phoneNumber : p.id),
      lid: p.id.endsWith("@lid") ? jidNormalizedUser(p.id) : null,
      admin: p.admin ?? null,
    }));
    const names = await contactNames(session, members.map((m) => m.jid));
    const rank = (a: string | null) => (a === "superadmin" ? 0 : a === "admin" ? 1 : 2);
    group = {
      description: meta.desc ?? null,
      createdAt: meta.creation ?? null,
      participants: members
        .map((m) => ({
          jid: m.jid,
          name: names.get(m.jid) ?? null,
          phone: m.jid.endsWith("@s.whatsapp.net") ? phoneOf(m.jid) : null,
          admin: m.admin,
          isMe: me.includes(m.jid) || (!!m.lid && me.includes(m.lid)),
        }))
        .sort((a, b) => Number(b.isMe) - Number(a.isMe) || rank(a.admin) - rank(b.admin) || (a.name ?? "~").localeCompare(b.name ?? "~")),
    };
  }

  const media = await db
    .selectFrom("wa_messages")
    .select(["id", "media_kind", "media_mime", "media_name", "timestamp"])
    .where("session_id", "=", session)
    .where("chat_jid", "=", jid)
    .where("media_kind", "is not", null)
    .where("media_kind", "!=", "sticker")
    .orderBy("timestamp", "desc")
    .limit(60)
    .execute();
  const url = mediaUrl(session, jid);
  return {
    ...chat,
    about,
    group,
    media: media.map((m) => ({ id: m.id, kind: m.media_kind!, mime: m.media_mime, name: m.media_name, timestamp: m.timestamp, url: url(m.id) })),
  };
};

// ponytail: the number shows "online" while someone has a chat open in the dashboard (pinged every minute),
// like WhatsApp Web; WhatsApp only sends typing/online updates to clients that are online themselves.
const onlineUntil = new Map<string, NodeJS.Timeout>();
const ONLINE_GRACE_MS = 90_000;

const findMessage = async (session: string, jid: string, id: string) => {
  const row = await db
    .selectFrom("wa_messages")
    .select(["raw", "from_me", "type", "timestamp"])
    .where("session_id", "=", session)
    .where("chat_jid", "=", jid)
    .where("id", "=", id)
    .executeTakeFirst();
  if (!row) throw new HTTPException(404, { message: "Message not found" });
  return { ...row, msg: parseRaw(row.raw) };
};

/** `quoted` = id of a stored message in this chat to reply to */
const replyTo = async (session: string, jid: string, quoted?: string): Promise<MiscMessageGenerationOptions | undefined> =>
  quoted ? { quoted: (await findMessage(session, jid, quoted)).msg } : undefined;

/** Apply our own action to the store right away instead of waiting for WhatsApp to echo it back. */
const echo = (session: string, ev: Partial<BaileysEventMap>) =>
  persistEvents(session, getConnectedSocket(session), ev).catch((e) => console.error(`[${session}] echo failed`, e));

// WhatsApp's own windows; outside them the phone ignores the request
const EDIT_WINDOW_S = 15 * 60;
const DELETE_WINDOW_S = 2 * 24 * 3600;

// ponytail: in-memory per process, 6h; profile picture URLs from WhatsApp expire after a few days anyway
const avatars = new Map<string, { url: string | null; at: number }>();
const AVATAR_TTL = 6 * 3600_000;

/** Media is downloaded from WhatsApp on first view, then served from disk. */
export const mediaResponse = async (c: Context, session: string, jid: string, id: string) => {
  const row = await db
    .selectFrom("wa_messages")
    .select(["media_kind", "media_mime", "media_name", "raw"])
    .where("session_id", "=", session)
    .where("chat_jid", "=", jid)
    .where("id", "=", id)
    .executeTakeFirst();
  if (!row?.media_kind) throw new HTTPException(404, { message: "Media not found" });

  const mime = row.media_mime ?? "application/octet-stream";
  const key = mediaKey(session, id);
  let data = await readFile(key);
  if (!data) {
    const sock = getSession(session)?.sock;
    try {
      // reuploadRequest asks the sender's phone to re-upload media whose CDN link expired
      data = (await downloadMediaMessage(parseRaw(row.raw), "buffer", {}, sock ? { logger, reuploadRequest: sock.updateMediaMessage } : undefined)) as Buffer;
    } catch {
      throw new HTTPException(410, { message: "Media is no longer available on WhatsApp" });
    }
    await cacheMedia(key, data);
  }

  const inline = INLINE_MIME.test(mime);
  const name = safeName(row.media_name ?? `${id}.${extensionFor(mime, null)}`);
  return c.body(new Uint8Array(data), 200, {
    "content-type": inline ? mime : "application/octet-stream",
    "content-disposition": `${inline ? "inline" : "attachment"}; filename="${name}"`,
    "content-security-policy": "sandbox",
    "x-content-type-options": "nosniff",
    "cache-control": "private, max-age=31536000, immutable",
  });
};

export const inboxRest = new Hono<AuthEnv>()
  /** Server-sent events: { session, chat } whenever stored chats/messages change, plus session status. */
  .get("/events", async (c) => {
    // ponytail: access is read when the stream opens; a member sees a changed assignment after reconnecting
    const scope = await sessionScope(c.get("user"));
    const allowed = (session: string) => !scope || scope.has(session);
    c.header("x-accel-buffering", "no"); // nginx would otherwise hold events back
    return streamSSE(c, async (stream) => {
      const onChange = (e: { session: string; chat: string | null }) =>
        void (allowed(e.session) && stream.writeSSE({ event: "change", data: JSON.stringify(e) }));
      const onStatus = (session: string, status: string) =>
        void (allowed(session) && stream.writeSSE({ event: "status", data: JSON.stringify({ session, status }) }));
      const onPresence = (e: { session: string; chat: string; from: string; state: string }) =>
        void (allowed(e.session) && stream.writeSSE({ event: "presence", data: JSON.stringify(e) }));
      inboxEvents.on("change", onChange);
      inboxEvents.on("presence", onPresence);
      waEvents.on("status", onStatus);
      stream.onAbort(() => {
        inboxEvents.off("change", onChange);
        inboxEvents.off("presence", onPresence);
        waEvents.off("status", onStatus);
      });
      while (!stream.aborted) {
        await stream.writeSSE({ event: "ping", data: "" }); // keeps proxies from closing an idle stream
        await stream.sleep(25_000);
      }
    });
  })
  // everything below is per session; registered after /events so it doesn't treat "events" as a session id
  .use("/:session/*", requireSessionAccess("session"))

  .get(
    "/:session/chats",
    validate(
      "query",
      z.object({
        q: z.string().trim().max(100).optional(),
        filter: z.enum(CHAT_FILTERS).default("all"),
        before: z.string().optional(),
      }),
    ),
    async (c) => c.json(await listChats(c.req.param("session"), c.req.valid("query"))),
  )

  .get("/:session/chats/:jid", async (c) => c.json(await getChat(c.req.param("session"), c.req.param("jid"))))

  .get(
    "/:session/chats/:jid/messages",
    validate("query", z.object({ limit: z.coerce.number().int().min(1).max(500).default(50) })),
    async (c) => {
      const { session, jid } = c.req.param();
      return c.json(await listMessages(session, jid, c.req.valid("query"), mediaUrl(session, jid)));
    },
  )

  .post(
    "/:session/chats/:jid/messages",
    validate("json", z.object({ text: z.string().trim().min(1).max(4096), quoted: z.string().optional() })),
    async (c) => {
      const { session, jid } = c.req.param();
      const { text, quoted } = c.req.valid("json");
      const sock = getConnectedSocket(session);
      // the sent message comes back through messages.upsert and is stored like any other
      const sent = await sock.sendMessage(jid, { text }, await replyTo(session, jid, quoted));
      return c.json({ id: sent?.key.id ?? null });
    },
  )

  .post(
    "/:session/chats/:jid/media",
    bodyLimit({
      maxSize: MAX_UPLOAD,
      onError: () => {
        throw new HTTPException(413, { message: `File is larger than ${MAX_UPLOAD / 1024 / 1024} MB` });
      },
    }),
    validate(
      "form",
      z.object({ file: z.file().max(MAX_UPLOAD), caption: z.string().trim().max(1024).optional(), quoted: z.string().optional() }),
    ),
    async (c) => {
      const { session, jid } = c.req.param();
      const { file, caption, quoted } = c.req.valid("form");
      const sock = getConnectedSocket(session);
      const data = Buffer.from(await file.arrayBuffer());
      const mimetype = file.type || "application/octet-stream";
      const kind = outgoingKind(mimetype);
      const content: AnyMessageContent =
        kind === "image"
          ? { image: data, mimetype, caption }
          : kind === "video"
            ? { video: data, mimetype, caption }
            : kind === "audio"
              ? { audio: data, mimetype }
              : { document: data, mimetype, fileName: file.name || "file", caption };

      const sent = await sock.sendMessage(jid, content, await replyTo(session, jid, quoted));
      // cache what we just uploaded so the inbox never has to download it back from WhatsApp
      if (sent?.key.id) await cacheMedia(mediaKey(session, sent.key.id), data);
      if (kind === "audio" && caption) await sock.sendMessage(jid, { text: caption }); // audio can't carry a caption
      return c.json({ id: sent?.key.id ?? null });
    },
  )

  .post(
    "/:session/chats/:jid/messages/:id/react",
    validate("json", z.object({ emoji: z.string().max(16).describe("empty string removes your reaction") })),
    async (c) => {
      const { session, jid, id } = c.req.param();
      const { emoji } = c.req.valid("json");
      const { msg } = await findMessage(session, jid, id);
      await getConnectedSocket(session).sendMessage(jid, { react: { text: emoji, key: msg.key } });
      await echo(session, { "messages.reaction": [{ key: msg.key, reaction: { text: emoji, key: { fromMe: true } } }] });
      return c.json({ ok: true });
    },
  )

  .post(
    "/:session/chats/:jid/messages/:id/edit",
    validate("json", z.object({ text: z.string().trim().min(1).max(4096) })),
    async (c) => {
      const { session, jid, id } = c.req.param();
      const { text } = c.req.valid("json");
      const m = await findMessage(session, jid, id);
      if (!m.from_me || m.type !== "text") throw new HTTPException(400, { message: "Only your own text messages can be edited" });
      if (Date.now() / 1000 - m.timestamp > EDIT_WINDOW_S) {
        throw new HTTPException(400, { message: "Messages can only be edited within 15 minutes" });
      }
      await getConnectedSocket(session).sendMessage(jid, { text, edit: m.msg.key });
      await echo(session, {
        "messages.update": [{ key: m.msg.key, update: { message: { editedMessage: { message: { conversation: text } } } } }],
      });
      return c.json({ ok: true });
    },
  )

  .post("/:session/chats/:jid/messages/:id/delete", async (c) => {
    const { session, jid, id } = c.req.param();
    const m = await findMessage(session, jid, id);
    if (!m.from_me) throw new HTTPException(400, { message: "Only your own messages can be deleted for everyone" });
    if (Date.now() / 1000 - m.timestamp > DELETE_WINDOW_S) {
      throw new HTTPException(400, { message: "Messages can only be deleted for everyone within 2 days" });
    }
    await getConnectedSocket(session).sendMessage(jid, { delete: m.msg.key });
    await echo(session, {
      "messages.update": [{ key: m.msg.key, update: { message: null, messageStubType: WAMessageStubType.REVOKE } }],
    });
    return c.json({ ok: true });
  })

  .get("/:session/chats/:jid/info", async (c) => c.json(await chatInfo(c.req.param("session"), c.req.param("jid"))))

  /** Keeps typing/online updates for this chat coming while it's open in the dashboard. */
  .post("/:session/chats/:jid/presence", async (c) => {
    const { session, jid } = c.req.param();
    const sock = getConnectedSocket(session);
    if (!onlineUntil.has(session)) await sock.sendPresenceUpdate("available");
    clearTimeout(onlineUntil.get(session));
    onlineUntil.set(
      session,
      setTimeout(() => {
        onlineUntil.delete(session);
        getSession(session)?.sock.sendPresenceUpdate("unavailable").catch(() => {});
      }, ONLINE_GRACE_MS).unref(),
    );
    await sock.presenceSubscribe(jid);
    return c.json({ ok: true });
  })

  /** New chat: is this number on WhatsApp, and under which JID? */
  .get(
    "/:session/lookup",
    validate("query", z.object({ phone: z.string().regex(/^\+?[\d\s()-]{6,24}$/, "Enter a phone number with country code") })),
    async (c) => {
      const sock = getConnectedSocket(c.req.param("session"));
      const [hit] = (await sock.onWhatsApp(toJid(c.req.valid("query").phone.replace(/[()]/g, "")))) ?? [];
      if (!hit?.exists) throw new HTTPException(404, { message: "This number isn't on WhatsApp" });
      return c.json({ jid: jidNormalizedUser(hit.jid) });
    },
  )

  /** Redirects to the WhatsApp CDN; 404 when there's no (visible) picture. */
  .get("/:session/avatar/:jid", async (c) => {
    const { session, jid } = c.req.param();
    const key = `${session}/${jid}`;
    let hit = avatars.get(key);
    if (!hit || Date.now() - hit.at > AVATAR_TTL) {
      const live = getSession(session);
      if (live?.status !== "connected") return c.body(null, 404);
      // throws for "no picture" and privacy-hidden pictures alike
      const url = (await live.sock.profilePictureUrl(jid, "preview", 5000).catch(() => null)) ?? null;
      hit = { url, at: Date.now() };
      avatars.set(key, hit);
    }
    c.header("cache-control", "private, max-age=3600");
    return hit.url ? c.redirect(hit.url) : c.body(null, 404);
  })

  .post("/:session/chats/:jid/read", async (c) => {
    const { session, jid } = c.req.param();
    await db.updateTable("wa_chats").set({ unread_count: 0 }).where("session_id", "=", session).where("jid", "=", jid).execute();
    const sock = getSession(session)?.status === "connected" ? getSession(session)!.sock : null;
    if (env.INBOX_READ_RECEIPTS && sock) {
      const recent = await db
        .selectFrom("wa_messages")
        .select("raw")
        .where("session_id", "=", session)
        .where("chat_jid", "=", jid)
        .where("from_me", "=", 0)
        .where("type", "!=", "call") // not messages: nothing to mark read
        .orderBy("timestamp", "desc")
        .limit(20)
        .execute();
      await sock.readMessages(recent.map((r) => parseRaw(r.raw).key)).catch(() => {});
    }
    inboxEvents.emit("change", { session, chat: jid });
    return c.json({ ok: true });
  })

  .get("/:session/media/:jid/:id", (c) => {
    const { session, jid, id } = c.req.param();
    return mediaResponse(c, session, jid, id);
  });
