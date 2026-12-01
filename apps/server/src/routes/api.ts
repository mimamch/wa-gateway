// Public HTTP API, kept path- and payload-compatible with v4.
import type { AnyMessageContent, WASocket } from "baileys";
import { Hono, type Context } from "hono";
import { HTTPException } from "hono/http-exception";
import QRCode from "qrcode";
import { z } from "zod";
import { audit } from "../audit.ts";
import { requireApiKey } from "../auth/index.ts";
import { isValidRecipient, toJid } from "../whatsapp/jid.ts";
import {
  deleteSession,
  getConnectedSocket,
  getSession,
  listSessions,
  startSession,
  waitForQr,
} from "../whatsapp/manager.ts";
import { CHAT_FILTERS, listChats, listMessages, mediaResponse } from "./inbox.ts";
import { httpUrl, validate } from "./validate.ts";

const sessionInfo = (id: string) => {
  const s = getSession(id);
  if (!s) throw new HTTPException(404, { message: `Session '${id}' not found` });
  return {
    session: id,
    status: s.status,
    details: { name: s.user?.name ?? "", phoneNumber: s.user?.phoneNumber ?? "" },
  };
};

/* ---------------------------------- schemas --------------------------------- */

// Shared by the validators below and the OpenAPI document (routes/openapi.ts).
const session = z.string().min(1).describe("Session ID, as created in the dashboard or via /session/start");
const base = z.object({
  session,
  to: z
    .string()
    .trim()
    .refine(isValidRecipient, "Use a phone number with country code, a group id or a WhatsApp JID")
    .describe("Phone number with country code (628123456789), group id, or a full JID"),
  is_group: z.boolean().optional().describe("Set true when `to` is a group id"),
});
const withText = base.extend({ text: z.string().describe("Message text / caption") });

export const schemas = {
  session: z.object({ session }),
  sendText: withText,
  sendImage: withText.extend({ image_url: httpUrl.describe("Public URL of the image") }),
  sendDocument: withText.extend({
    document_url: httpUrl.describe("Public URL of the file"),
    document_name: z.string().describe("File name shown to the recipient, with extension (invoice.pdf)"),
  }),
  sendVideo: base.extend({
    text: z.string().optional().describe("Optional caption"),
    video_url: httpUrl.describe("Public URL of the video (mp4)"),
  }),
  sendSticker: base.extend({ image_url: httpUrl.describe("Public URL of a webp/png image") }),
  sendAudio: base.extend({
    audio_url: httpUrl.describe("Public URL of the audio file"),
    as_voice_note: z.boolean().optional().describe("Send as a voice note (push-to-talk)"),
  }),
  sendPoll: base.extend({
    name: z.string().describe("Poll question"),
    options: z.array(z.string()).min(2).max(12).describe("2 to 12 answer options"),
    selectable_count: z.number().int().min(1).optional().describe("How many options a voter may pick (default 1)"),
  }),
  chats: z.object({
    q: z.string().trim().max(100).optional().describe("Search by name, phone number or JID"),
    filter: z.enum(CHAT_FILTERS).default("all").describe("`archived` lists only archived chats; the others leave them out"),
    limit: z.coerce.number().int().min(1).max(500).default(100).describe("Chats per page, most recent first (pinned chats come first on page one)"),
    before: z.string().optional().describe("`next_before` from the previous page"),
  }),
  messages: z.object({
    limit: z.coerce.number().int().min(1).max(500).default(50).describe("Max messages per page"),
    before: z.string().optional().describe("Message id from `next_before` of the previous page, to get older messages"),
  }),
  profile: z.object({
    session,
    target: z
      .string()
      .refine((v) => v.includes("@s.whatsapp.net") || v.includes("@g.us"), {
        message: "target must contain '@s.whatsapp.net' or '@g.us'",
      })
      .describe("Full JID, e.g. 628123456789@s.whatsapp.net or 1203630…@g.us"),
  }),
};

/* ---------------------------------- /session --------------------------------- */


const start = async (c: Context, session: string) => {
  const s = await startSession(session); // throws if it already exists
  await audit(c, "session.create", session);
  return waitForQr(s);
};

export const sessionApi = new Hono()
  .use(requireApiKey)
  .get("/", (c) => c.json({ data: listSessions().map((s) => sessionInfo(s.id)) }))
  .post("/start", validate("json", schemas.session), async (c) => {
    const qr = await start(c, c.req.valid("json").session);
    return qr ? c.json({ qr }) : c.json({ data: { message: "Connected" } });
  })
  .get("/start", validate("query", schemas.session), async (c) => {
    const qr = await start(c, c.req.valid("query").session);
    if (!qr) return c.json({ data: { message: "Connected" } });
    return c.html(`<img src="${await QRCode.toDataURL(qr)}" alt="QR code" />`);
  })
  .all("/logout", async (c) => {
    const body = c.req.method === "GET" ? {} : await c.req.json().catch(() => ({}));
    const id = c.req.query("session") || body.session || "";
    if (getSession(id)) await audit(c, "session.delete", id);
    await deleteSession(id);
    return c.json({ data: "success" });
  })
  /* ---------- message history (what the inbox stores, see HISTORY_SYNC_DAYS) ---------- */
  .get("/:session/chats", validate("query", schemas.chats), async (c) => {
    const id = sessionInfo(c.req.param("session")).session;
    const { chats, next } = await listChats(id, c.req.valid("query"));
    return c.json({ data: chats, next_before: next });
  })
  .get("/:session/chats/:chat/messages", validate("query", schemas.messages), async (c) => {
    const id = sessionInfo(c.req.param("session")).session;
    const jid = toJid(c.req.param("chat"));
    const q = c.req.valid("query");
    const base = `/session/${encodeURIComponent(id)}/chats/${encodeURIComponent(jid)}/messages`;
    const data = await listMessages(id, jid, q, (msg) => `${base}/${encodeURIComponent(msg)}/media`);
    return c.json({ data, next_before: data.length === q.limit ? data[0]!.id : null });
  })
  .get("/:session/chats/:chat/messages/:id/media", (c) => {
    const id = sessionInfo(c.req.param("session")).session;
    return mediaResponse(c, id, toJid(c.req.param("chat")), c.req.param("id"));
  })
  .get("/:session", (c) => {
    const info = sessionInfo(c.req.param("session"));
    const user = getSession(info.session)?.sock.user as Record<string, string> | undefined;
    return c.json({
      success: true,
      data: {
        ...info,
        connection: { isConnected: info.status === "connected", lastUpdate: new Date().toISOString() },
        metadata: {
          platform: user?.platform || "unknown",
          deviceManufacturer: user?.deviceManufacturer || "unknown",
          deviceModel: user?.deviceModel || "unknown",
        },
      },
    });
  })
  .delete("/:session", async (c) => {
    const id = sessionInfo(c.req.param("session")).session;
    await deleteSession(id);
    await audit(c, "session.delete", id);
    return c.json({
      success: true,
      message: `Session '${id}' deleted successfully`,
      data: { session: id, deletedAt: new Date().toISOString() },
    });
  });

/* ---------------------------------- /message --------------------------------- */


// ponytail: per-process cache; a number that joins WhatsApp is accepted again after an hour
const registered = new Map<string, { exists: boolean; at: number }>();
const KNOWN_FOR_MS = { yes: 24 * 3600_000, no: 3600_000 };

/**
 * Baileys "sends" to numbers that aren't on WhatsApp without any error (the message only reaches
 * your own devices), so check first and answer with a clear 400.
 */
const assertOnWhatsApp = async (sock: WASocket, jid: string) => {
  if (!jid.endsWith("@s.whatsapp.net")) return; // groups and LIDs exist by definition
  let hit = registered.get(jid);
  if (!hit || Date.now() - hit.at > (hit.exists ? KNOWN_FOR_MS.yes : KNOWN_FOR_MS.no)) {
    try {
      const [result] = (await sock.onWhatsApp(jid)) ?? [];
      hit = { exists: Boolean(result?.exists), at: Date.now() };
    } catch (error) {
      console.warn(`[api] couldn't check ${jid} on WhatsApp, sending anyway:`, (error as Error).message);
      return;
    }
    if (registered.size > 50_000) registered.clear();
    registered.set(jid, hit);
  }
  if (!hit.exists) throw new HTTPException(400, { message: `${jid.split("@")[0]} is not registered on WhatsApp` });
};

const send = async (
  p: z.infer<typeof base>,
  content: AnyMessageContent,
  typingText = "",
) => {
  const sock = getConnectedSocket(p.session);
  const jid = toJid(p.to, p.is_group);
  await assertOnWhatsApp(sock, jid);
  if (typingText) {
    // v4 behaviour: show "typing…" proportional to text length (max 5s) before sending
    await sock.sendPresenceUpdate("composing", jid);
    await new Promise((r) => setTimeout(r, Math.min(5000, typingText.length * 100)));
    await sock.sendPresenceUpdate("available", jid);
  }
  return sock.sendMessage(jid, content);
};

const mimeByExt: Record<string, string> = {
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  csv: "text/csv",
  txt: "text/plain",
  zip: "application/zip",
  json: "application/json",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  mp3: "audio/mpeg",
  mp4: "video/mp4",
};

export const messageApi = new Hono()
  .use(requireApiKey)
  .post("/send-text", validate("json", schemas.sendText), async (c) => {
    const p = c.req.valid("json");
    return c.json({ data: await send(p, { text: p.text }, p.text) });
  })
  /** @deprecated use POST /message/send-text */
  .get("/send-text", validate("query", schemas.sendText.omit({ is_group: true })), async (c) => {
    const p = c.req.valid("query");
    return c.json({ data: await send(p, { text: p.text }) });
  })
  .post("/send-image", validate("json", schemas.sendImage), async (c) => {
    const p = c.req.valid("json");
    return c.json({ data: await send(p, { image: { url: p.image_url }, caption: p.text }, p.text) });
  })
  .post(
    "/send-document",
    validate("json", schemas.sendDocument),
    async (c) => {
      const p = c.req.valid("json");
      const ext = p.document_name.includes(".") ? p.document_name.split(".").pop()!.toLowerCase() : "";
      if (!ext) throw new HTTPException(400, { message: "Filename must include valid extension" });
      const mimetype = mimeByExt[ext] ?? "application/octet-stream";
      return c.json({
        data: await send(
          p,
          { document: { url: p.document_url }, fileName: p.document_name, mimetype, caption: p.text },
          p.text,
        ),
      });
    },
  )
  .post(
    "/send-video",
    validate("json", schemas.sendVideo),
    async (c) => {
      const p = c.req.valid("json");
      return c.json({
        data: await send(p, { video: { url: p.video_url }, caption: p.text ?? "" }, p.text),
      });
    },
  )
  .post("/send-sticker", validate("json", schemas.sendSticker), async (c) => {
    const p = c.req.valid("json");
    return c.json({ data: await send(p, { sticker: { url: p.image_url } }) });
  })
  .post(
    "/send-audio",
    validate("json", schemas.sendAudio),
    async (c) => {
      const p = c.req.valid("json");
      return c.json({ data: await send(p, { audio: { url: p.audio_url }, ptt: p.as_voice_note ?? false }) });
    },
  )
  .post(
    "/send-poll",
    validate("json", schemas.sendPoll),
    async (c) => {
      const p = c.req.valid("json");
      return c.json({
        data: await send(p, {
          poll: { name: p.name, values: p.options, selectableCount: p.selectable_count ?? 1 },
        }),
      });
    },
  );

/* ---------------------------------- /profile --------------------------------- */

export const profileApi = new Hono().use(requireApiKey).post(
  "/",
  validate("json", schemas.profile),
  async (c) => {
    const { session, target } = c.req.valid("json");
    const sock = getConnectedSocket(session);
    const exists = target.endsWith("@g.us")
      ? Boolean((await sock.groupMetadata(target).catch(() => null))?.id)
      : Boolean((await sock.onWhatsApp(target))?.[0]?.exists);
    if (!exists) throw new HTTPException(400, { message: "Target is not registered" });

    const [picture, status] = await Promise.allSettled([
      sock.profilePictureUrl(target, "image", 5000),
      sock.fetchStatus(target),
    ]);
    return c.json({
      data: {
        profilePictureUrl: picture.status === "fulfilled" ? picture.value || null : null,
        status: status.status === "fulfilled" ? status.value || null : null,
      },
    });
  },
);
