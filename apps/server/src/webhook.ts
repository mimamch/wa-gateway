import { createHmac, randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import type { WAMessage } from "baileys";
import { db, now } from "./db/index.ts";
import { env } from "./env.ts";
import { saveIncomingMedia, type MediaFiles } from "./whatsapp/media.ts";
import { messageText, messageType } from "./whatsapp/message-info.ts";
import { waEvents } from "./whatsapp/manager.ts";

export const WEBHOOK_EVENTS = ["message.received", "message.sent", "message.status", "call", "session.status"] as const;
export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number] | "webhook.test";

// ponytail: fixed retry schedule; make configurable if someone needs longer outages covered (~43 min total now)
const RETRY_DELAYS_S = [10, 30, 120, 600, 1800];
const MAX_ATTEMPTS = RETRY_DELAYS_S.length + 1;
const KEEP_DELIVERIES_DAYS = 7;

/* --------------------------------- payloads --------------------------------- */

const messageData = (m: WAMessage, media: MediaFiles | null) => {
  const isGroup = m.key.remoteJid?.endsWith("@g.us") ?? false;
  const mediaEntry = media && Object.entries(media).find(([, file]) => file);
  return {
    id: m.key.id,
    chat: m.key.remoteJid,
    chat_alt: m.key.remoteJidAlt ?? null,
    from: isGroup ? m.key.participant : m.key.remoteJid,
    from_alt: (isGroup ? m.key.participantAlt : m.key.remoteJidAlt) ?? null,
    from_me: Boolean(m.key.fromMe),
    is_group: isGroup,
    push_name: m.pushName ?? null,
    type: messageType(m.message),
    text: messageText(m.message),
    media: mediaEntry ? { type: mediaEntry[0], file: mediaEntry[1], url: `/media/${mediaEntry[1]}` } : null,
    timestamp: Number(m.messageTimestamp ?? 0) || null,
  };
};

/* ------------------------------ live monitor -------------------------------- */

export type MonitorEvent = { id: number; at: string; session: string; event: WebhookEvent; data: unknown };

// ponytail: in-memory ring of the last 200 events, lost on restart; persist it if people need older events
const KEEP_EVENTS = 200;
export const recentEvents: MonitorEvent[] = [];
export const monitor = new EventEmitter<{ event: [MonitorEvent] }>();
let eventSeq = 0;

/** Feeds the dashboard's event monitor with exactly what webhooks receive (minus downloaded media). */
const observe = (session: string, event: WebhookEvent, data: unknown) => {
  const e = { id: ++eventSeq, at: now(), session, event, data };
  recentEvents.push(e);
  if (recentEvents.length > KEEP_EVENTS) recentEvents.shift();
  monitor.emit("event", e);
};

/* ---------------------------------- queue ----------------------------------- */

type Hook = { id: string; events: string };

const hooksFor = async (session: string, event: WebhookEvent) => {
  const hooks: Hook[] = await db
    .selectFrom("webhooks")
    .select(["id", "events"])
    .where("enabled", "=", 1)
    .where((eb) => eb.or([eb("session_id", "is", null), eb("session_id", "=", session)]))
    .execute();
  return hooks.filter((h) => (JSON.parse(h.events) as string[]).includes(event));
};

export const enqueue = async (webhookIds: string[], event: WebhookEvent, session: string, data: unknown) => {
  if (!webhookIds.length) return;
  const payload = JSON.stringify({ event, session, timestamp: now(), data });
  const at = now();
  await db
    .insertInto("webhook_deliveries")
    .values(
      webhookIds.map((webhook_id) => ({
        id: randomUUID(),
        webhook_id,
        event,
        payload,
        status: "pending" as const,
        attempts: 0,
        next_attempt_at: at,
        created_at: at,
        updated_at: at,
      })),
    )
    .execute();
  void deliverDue();
};

/* ---------------------------------- worker ---------------------------------- */

export const sign = (secret: string, body: string) => `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;

const attempt = async (d: { id: string; url: string; secret: string; event: string; payload: string; attempts: number }) => {
  const started = Date.now();
  let response_status: number | null = null;
  let response_body: string | null = null;
  let error: string | null = null;
  try {
    const res = await fetch(d.url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "user-agent": "wa-gateway-webhook",
        "x-wag-event": d.event,
        "x-wag-delivery": d.id,
        "x-wag-signature": sign(d.secret, d.payload),
      },
      body: d.payload,
      signal: AbortSignal.timeout(10_000),
    });
    response_status = res.status;
    response_body = (await res.text()).slice(0, 2000);
    if (!res.ok) error = `HTTP ${res.status}`;
  } catch (e) {
    error = e instanceof Error ? (e.cause instanceof Error ? e.cause.message : e.message) : String(e);
  }

  const attempts = d.attempts + 1;
  const ok = !error;
  const retryIn = RETRY_DELAYS_S[attempts - 1];
  await db
    .updateTable("webhook_deliveries")
    .set({
      status: ok ? "success" : attempts >= MAX_ATTEMPTS ? "failed" : "pending",
      attempts,
      next_attempt_at: ok || attempts >= MAX_ATTEMPTS ? null : new Date(Date.now() + retryIn! * 1000).toISOString(),
      response_status,
      response_body,
      error,
      duration_ms: Date.now() - started,
      updated_at: now(),
    })
    .where("id", "=", d.id)
    .execute();
};

let running = false;
export const deliverDue = async () => {
  if (running) return;
  running = true;
  try {
    // ponytail: single in-process worker, 20 at a time; move to a queue/worker process if volume demands it
    for (;;) {
      const due = await db
        .selectFrom("webhook_deliveries as d")
        .innerJoin("webhooks as w", "w.id", "d.webhook_id")
        .select(["d.id", "w.url", "w.secret", "d.event", "d.payload", "d.attempts"])
        .where("d.status", "=", "pending")
        .where("d.next_attempt_at", "<=", now())
        .where("w.enabled", "=", 1)
        .orderBy("d.next_attempt_at")
        .limit(20)
        .execute();
      if (!due.length) break;
      await Promise.all(due.map(attempt));
    }
  } catch (error) {
    console.error("[webhook] delivery loop failed:", error);
  } finally {
    running = false;
  }
};

const pruneDeliveries = () =>
  db
    .deleteFrom("webhook_deliveries")
    .where("created_at", "<", new Date(Date.now() - KEEP_DELIVERIES_DAYS * 864e5).toISOString())
    .where("status", "!=", "pending")
    .execute()
    .catch((e) => console.error("[webhook] prune failed:", e));

/* ------------------------------ v4 global webhook ---------------------------- */

const postLegacy = (path: string, body: unknown) =>
  fetch(`${env.WEBHOOK_BASE_URL}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", key: env.KEY },
    body: JSON.stringify(body),
  })
    .then((res) => {
      if (!res.ok) console.error(`[webhook] ${path} → HTTP ${res.status}`);
    })
    .catch((error) => console.error(`[webhook] ${path} failed:`, error.message));

/* ---------------------------------- wiring ---------------------------------- */

/** Async listeners must not throw: an unhandled rejection would crash the process. */
const safe =
  <A extends unknown[]>(fn: (...args: A) => Promise<void>) =>
  (...args: A) =>
    void fn(...args).catch((error) => console.error("[webhook] handler failed:", error));

export const registerWebhooks = () => {
  waEvents.on("status", safe(async (session, status) => {
    observe(session, "session.status", { status });
    if (env.WEBHOOK_BASE_URL) postLegacy("/session", { session, status });
    const hooks = await hooksFor(session, "session.status");
    await enqueue(hooks.map((h) => h.id), "session.status", session, { status });
  }));

  waEvents.on("message", safe(async (session, m) => {
    if (m.key.remoteJid?.endsWith("@broadcast")) return; // status updates, broadcast lists
    const event = m.key.fromMe ? "message.sent" : "message.received";
    observe(session, event, messageData(m, null));
    const hooks = await hooksFor(session, event);
    const legacy = Boolean(env.WEBHOOK_BASE_URL) && !m.key.fromMe;
    if (!hooks.length && !legacy) return;

    // Incoming media is downloaded once and shared by every webhook; sent media is already known to the sender.
    let media: MediaFiles | null = null;
    if (!m.key.fromMe) {
      media = await saveIncomingMedia(m).catch((error) => {
        console.error(`[${session}] media download failed`, error);
        return { image: null, video: null, document: null, audio: null };
      });
    }

    if (legacy) {
      postLegacy("/message", {
        session,
        from: m.key.remoteJid ?? null,
        // Baileys 7: when `from` is a LID (…@lid), this carries the phone-number JID if known
        from_alt: m.key.remoteJidAlt ?? null,
        message: messageText(m.message),
        media,
      });
    }
    await enqueue(hooks.map((h) => h.id), event, session, messageData(m, media));
  }));

  waEvents.on("receipt", safe(async (session, key, status) => {
    const data = { id: key.id, chat: key.remoteJid, from_me: Boolean(key.fromMe), status };
    observe(session, "message.status", data);
    const hooks = await hooksFor(session, "message.status");
    await enqueue(hooks.map((h) => h.id), "message.status", session, data);
  }));

  waEvents.on("call", safe(async (session, call) => {
    observe(session, "call", call);
    const hooks = await hooksFor(session, "call");
    await enqueue(hooks.map((h) => h.id), "call", session, call);
  }));

  setInterval(() => void deliverDue(), 5_000).unref();
  setInterval(() => void pruneDeliveries(), 3_600_000).unref();
  void deliverDue(); // resume anything left pending before a restart
};
