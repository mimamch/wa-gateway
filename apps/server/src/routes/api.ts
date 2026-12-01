// Public HTTP API, kept path- and payload-compatible with v4.
import type { AnyMessageContent } from "baileys";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import QRCode from "qrcode";
import { z } from "zod";
import { requireApiKey } from "../auth/index.ts";
import { toJid } from "../whatsapp/jid.ts";
import {
  deleteSession,
  getConnectedSocket,
  getSession,
  listSessions,
  startSession,
  waitForQr,
} from "../whatsapp/manager.ts";
import { validate } from "./validate.ts";

const sessionInfo = (id: string) => {
  const s = getSession(id);
  if (!s) throw new HTTPException(404, { message: `Session '${id}' not found` });
  return {
    session: id,
    status: s.status,
    details: { name: s.user?.name ?? "", phoneNumber: s.user?.phoneNumber ?? "" },
  };
};

/* ---------------------------------- /session --------------------------------- */

const sessionSchema = z.object({ session: z.string().min(1) });

const start = async (session: string) => {
  const s = await startSession(session);
  return waitForQr(s);
};

export const sessionApi = new Hono()
  .use(requireApiKey)
  .get("/", (c) => c.json({ data: listSessions().map((s) => sessionInfo(s.id)) }))
  .post("/start", validate("json", sessionSchema), async (c) => {
    const qr = await start(c.req.valid("json").session);
    return qr ? c.json({ qr }) : c.json({ data: { message: "Connected" } });
  })
  .get("/start", validate("query", sessionSchema), async (c) => {
    const qr = await start(c.req.valid("query").session);
    if (!qr) return c.json({ data: { message: "Connected" } });
    return c.html(`<img src="${await QRCode.toDataURL(qr)}" alt="QR code" />`);
  })
  .all("/logout", async (c) => {
    const body = c.req.method === "GET" ? {} : await c.req.json().catch(() => ({}));
    await deleteSession(c.req.query("session") || body.session || "");
    return c.json({ data: "success" });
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
    return c.json({
      success: true,
      message: `Session '${id}' deleted successfully`,
      data: { session: id, deletedAt: new Date().toISOString() },
    });
  });

/* ---------------------------------- /message --------------------------------- */

const base = z.object({
  session: z.string(),
  to: z.string(),
  is_group: z.boolean().optional(),
});
const withText = base.extend({ text: z.string() });

const send = async (
  p: z.infer<typeof base>,
  content: AnyMessageContent,
  typingText = "",
) => {
  const sock = getConnectedSocket(p.session);
  const jid = toJid(p.to, p.is_group);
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
  .post("/send-text", validate("json", withText), async (c) => {
    const p = c.req.valid("json");
    return c.json({ data: await send(p, { text: p.text }, p.text) });
  })
  /** @deprecated use POST /message/send-text */
  .get("/send-text", validate("query", withText.omit({ is_group: true })), async (c) => {
    const p = c.req.valid("query");
    return c.json({ data: await send(p, { text: p.text }) });
  })
  .post("/send-image", validate("json", withText.extend({ image_url: z.string() })), async (c) => {
    const p = c.req.valid("json");
    return c.json({ data: await send(p, { image: { url: p.image_url }, caption: p.text }, p.text) });
  })
  .post(
    "/send-document",
    validate("json", withText.extend({ document_url: z.string(), document_name: z.string() })),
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
    validate("json", base.extend({ text: z.string().optional(), video_url: z.string() })),
    async (c) => {
      const p = c.req.valid("json");
      return c.json({
        data: await send(p, { video: { url: p.video_url }, caption: p.text ?? "" }, p.text),
      });
    },
  )
  .post("/send-sticker", validate("json", base.extend({ image_url: z.string() })), async (c) => {
    const p = c.req.valid("json");
    return c.json({ data: await send(p, { sticker: { url: p.image_url } }) });
  })
  .post(
    "/send-audio",
    validate("json", base.extend({ audio_url: z.string(), as_voice_note: z.boolean().optional() })),
    async (c) => {
      const p = c.req.valid("json");
      return c.json({ data: await send(p, { audio: { url: p.audio_url }, ptt: p.as_voice_note ?? false }) });
    },
  )
  .post(
    "/send-poll",
    validate(
      "json",
      base.extend({
        name: z.string(),
        options: z.array(z.string()).min(2).max(12),
        selectable_count: z.number().int().min(1).optional(),
      }),
    ),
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
  validate(
    "json",
    z.object({
      session: z.string(),
      target: z.string().refine((v) => v.includes("@s.whatsapp.net") || v.includes("@g.us"), {
        message: "target must contain '@s.whatsapp.net' or '@g.us'",
      }),
    }),
  ),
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
