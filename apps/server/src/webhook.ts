import { env } from "./env.ts";
import { saveIncomingMedia } from "./whatsapp/media.ts";
import { waEvents } from "./whatsapp/manager.ts";

// v4-compatible global webhook. Per-session webhooks with retry + delivery log come next.
const post = (path: string, body: unknown) =>
  fetch(`${env.WEBHOOK_BASE_URL}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", key: env.KEY },
    body: JSON.stringify(body),
  })
    .then((res) => {
      if (!res.ok) console.error(`[webhook] ${path} → HTTP ${res.status}`);
    })
    .catch((error) => console.error(`[webhook] ${path} failed:`, error.message));

export const registerWebhooks = () => {
  if (!env.WEBHOOK_BASE_URL) return;

  waEvents.on("status", (session, status) => post("/session", { session, status }));

  waEvents.on("message", async (session, m) => {
    if (m.key.fromMe || m.key.remoteJid?.includes("broadcast")) return;
    const msg = m.message;
    let media;
    try {
      media = await saveIncomingMedia(m);
    } catch (error) {
      console.error(`[${session}] media download failed`, error);
      media = { image: null, video: null, document: null, audio: null };
    }
    await post("/message", {
      session,
      from: m.key.remoteJid ?? null,
      // Baileys 7: when `from` is a LID (…@lid), this carries the phone-number JID if known
      from_alt: m.key.remoteJidAlt ?? null,
      message:
        msg?.conversation ||
        msg?.extendedTextMessage?.text ||
        msg?.imageMessage?.caption ||
        msg?.videoMessage?.caption ||
        msg?.documentMessage?.caption ||
        msg?.contactMessage?.displayName ||
        msg?.locationMessage?.comment ||
        msg?.liveLocationMessage?.caption ||
        null,
      media,
    });
  });
};
