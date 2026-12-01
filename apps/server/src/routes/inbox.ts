// Dashboard inbox API (mounted under /rest/inbox, any logged-in user).
import fs from "node:fs/promises";
import path from "node:path";
import { downloadMediaMessage, type AnyMessageContent } from "baileys";
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { HTTPException } from "hono/http-exception";
import { streamSSE } from "hono/streaming";
import { z } from "zod";
import type { AuthEnv } from "../auth/index.ts";
import { db } from "../db/index.ts";
import { env } from "../env.ts";
import { getConnectedSocket, getSession, logger, waEvents } from "../whatsapp/manager.ts";
import { extensionFor } from "../whatsapp/message-info.ts";
import { inboxEvents, parseRaw } from "../whatsapp/store.ts";
import { validate } from "./validate.ts";

const phoneOf = (jid: string) => (jid.endsWith("@s.whatsapp.net") ? `+${jid.split("@")[0]}` : jid.split("@")[0]!);
const safeName = (s: string) => s.replace(/[^\w.-]/g, "_");

// outside MEDIA_DIR on purpose: /media/* is public, inbox media needs a dashboard login.
// Named by message id only, so a file uploaded from the inbox can be cached before its message row exists.
const mediaPath = (session: string, id: string) => path.join(env.DATA_DIR, "inbox-media", safeName(session), safeName(id));
const cacheMedia = async (file: string, data: Uint8Array) => {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, data);
};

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

type ChatQuery = { q?: string; limit?: number };
type MessageQuery = { limit: number; before?: string };

export const listChats = async (session: string, { q, limit = 200 }: ChatQuery) => {
  let query = db
    .selectFrom("wa_chats as ch")
    .leftJoin("wa_contacts as ct", (j) => j.onRef("ct.session_id", "=", "ch.session_id").onRef("ct.jid", "=", "ch.jid"))
    .select([
      "ch.jid",
      "ch.name",
      "ch.unread_count",
      "ch.last_message_at",
      "ch.last_message",
      "ch.last_message_from_me",
      "ct.name as contact_name",
      "ct.notify",
    ])
    .where("ch.session_id", "=", session)
    .orderBy("ch.last_message_at", "desc")
    .limit(limit);
  if (q) {
    const like = `%${q.toLowerCase()}%`;
    query = query.where((eb) =>
      eb.or((["ch.name", "ct.name", "ct.notify", "ch.jid"] as const).map((col) => eb(eb.fn("lower", [col]), "like", like))),
    );
  }
  const rows = await query.execute();
  return rows.map((r) => ({
    jid: r.jid,
    name: r.contact_name || r.name || r.notify || phoneOf(r.jid),
    phone: r.jid.endsWith("@s.whatsapp.net") ? phoneOf(r.jid) : null,
    isGroup: r.jid.endsWith("@g.us"),
    unread: r.unread_count,
    lastMessage: r.last_message,
    lastMessageFromMe: Boolean(r.last_message_from_me),
    lastMessageAt: r.last_message_at,
  }));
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
  const rows = await query.execute();
  const names = await contactNames(session, [...new Set(rows.map((r) => r.sender_jid).filter((j): j is string => !!j))]);
  return rows.reverse().map((r) => ({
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
  }));
};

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
  const file = mediaPath(session, id);
  let data: Buffer | null = await fs.readFile(file).catch(() => null);
  if (!data) {
    const sock = getSession(session)?.sock;
    try {
      // reuploadRequest asks the sender's phone to re-upload media whose CDN link expired
      data = (await downloadMediaMessage(parseRaw(row.raw), "buffer", {}, sock ? { logger, reuploadRequest: sock.updateMediaMessage } : undefined)) as Buffer;
    } catch {
      throw new HTTPException(410, { message: "Media is no longer available on WhatsApp" });
    }
    await cacheMedia(file, data);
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
  .get("/events", (c) =>
    streamSSE(c, async (stream) => {
      const onChange = (e: { session: string; chat: string | null }) =>
        void stream.writeSSE({ event: "change", data: JSON.stringify(e) });
      const onStatus = (session: string, status: string) =>
        void stream.writeSSE({ event: "status", data: JSON.stringify({ session, status }) });
      inboxEvents.on("change", onChange);
      waEvents.on("status", onStatus);
      stream.onAbort(() => {
        inboxEvents.off("change", onChange);
        waEvents.off("status", onStatus);
      });
      while (!stream.aborted) {
        await stream.writeSSE({ event: "ping", data: "" }); // keeps proxies from closing an idle stream
        await stream.sleep(25_000);
      }
    }),
  )

  .get("/:session/chats", validate("query", z.object({ q: z.string().trim().max(100).optional() })), async (c) =>
    c.json(await listChats(c.req.param("session"), c.req.valid("query"))),
  )

  .get(
    "/:session/chats/:jid/messages",
    validate("query", z.object({ limit: z.coerce.number().int().min(1).max(500).default(50) })),
    async (c) => {
      const { session, jid } = c.req.param();
      const url = (id: string) =>
        `/rest/inbox/${encodeURIComponent(session)}/media/${encodeURIComponent(jid)}/${encodeURIComponent(id)}`;
      return c.json(await listMessages(session, jid, c.req.valid("query"), url));
    },
  )

  .post(
    "/:session/chats/:jid/messages",
    validate("json", z.object({ text: z.string().trim().min(1).max(4096) })),
    async (c) => {
      const { session, jid } = c.req.param();
      // the sent message comes back through messages.upsert and is stored like any other
      const sent = await getConnectedSocket(session).sendMessage(jid, { text: c.req.valid("json").text });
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
    validate("form", z.object({ file: z.file().max(MAX_UPLOAD), caption: z.string().trim().max(1024).optional() })),
    async (c) => {
      const { session, jid } = c.req.param();
      const { file, caption } = c.req.valid("form");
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

      const sent = await sock.sendMessage(jid, content);
      // cache what we just uploaded so the inbox never has to download it back from WhatsApp
      if (sent?.key.id) await cacheMedia(mediaPath(session, sent.key.id), data);
      if (kind === "audio" && caption) await sock.sendMessage(jid, { text: caption }); // audio can't carry a caption
      return c.json({ id: sent?.key.id ?? null });
    },
  )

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
