import { EventEmitter } from "node:events";
import makeWASocket, {
  Browsers,
  DisconnectReason,
  fetchLatestBaileysVersion,
  makeCacheableSignalKeyStore,
  WAMessageStubType,
  type WAMessage,
  type WAMessageKey,
  type WASocket,
} from "baileys";
import { HTTPException } from "hono/http-exception";
import pino from "pino";
import { db, now } from "../db/index.ts";
import { env } from "../env.ts";
import { useDbAuthState } from "./auth-state.ts";
import { RECEIPT_STATUSES, type ReceiptStatus } from "./message-info.ts";
import {
  deleteInboxData,
  getStoredMessage,
  persistCall,
  persistCallLog,
  persistEvents,
  type CallInfo,
  type CallLogEvent,
} from "./store.ts";

export type SessionStatus = "connecting" | "connected" | "disconnected";

export type LiveSession = {
  id: string;
  sock: WASocket;
  status: SessionStatus;
  qr: string | null;
  /** epoch ms when WhatsApp replaces the current QR */
  qrExpiresAt: number | null;
  pairingCode: string | null;
  user: { name: string; phoneNumber: string } | null;
  retries: number;
};


type Events = {
  status: [sessionId: string, status: SessionStatus];
  message: [sessionId: string, message: WAMessage];
  receipt: [sessionId: string, key: WAMessageKey, status: ReceiptStatus];
  call: [sessionId: string, call: CallInfo];
};

// Baileys turns missed and group calls into messages too; the `call` event already covers them
const CALL_STUBS: (number | null | undefined)[] = [
  WAMessageStubType.CALL_MISSED_VOICE,
  WAMessageStubType.CALL_MISSED_VIDEO,
  WAMessageStubType.CALL_MISSED_GROUP_VOICE,
  WAMessageStubType.CALL_MISSED_GROUP_VIDEO,
];

/** Webhooks (and later SSE/logging) subscribe here. */
export const waEvents = new EventEmitter<Events>();

const sessions = new Map<string, LiveSession>();
export const logger = pino({ level: env.BAILEYS_LOG_LEVEL });
let version: ReturnType<typeof fetchLatestBaileysVersion> | undefined;

const setStatus = (s: LiveSession, status: SessionStatus) => {
  if (s.status === status) return;
  s.status = status;
  console.log(`[${s.id}] ${status}`);
  waEvents.emit("status", s.id, status);
};

const connect = async (id: string, phoneNumber?: string) => {
  const { state, saveCreds } = await useDbAuthState(id);
  version ??= fetchLatestBaileysVersion();
  const sock = makeWASocket({
    version: (await version).version,
    auth: { creds: state.creds, keys: makeCacheableSignalKeyStore(state.keys, logger) },
    logger,
    browser: Browsers.ubuntu("Chrome"),
    markOnlineOnConnect: false,
    // inbox: recent history only (HISTORY_SYNC_DAYS), and let Baileys look up stored messages for retries
    syncFullHistory: false,
    shouldSyncHistoryMessage: () => env.HISTORY_SYNC_DAYS > 0,
    getMessage: getStoredMessage(id),
  });

  const prev = sessions.get(id);
  const s: LiveSession = {
    id,
    sock,
    status: prev?.status ?? "connecting",
    qr: null,
    qrExpiresAt: null,
    pairingCode: null,
    user: prev?.user ?? null,
    retries: prev?.retries ?? 0,
  };
  sessions.set(id, s);
  let pairingRequested = false;
  let qrCount = 0;

  sock.ev.process(async (events) => {
    // ignore events from a socket that was replaced (reconnect) or removed (logout)
    if (sessions.get(id)?.sock !== sock) return;

    if (events["creds.update"]) await saveCreds();
    await persistEvents(id, sock, events).catch((e) => console.error(`[${id}] inbox store failed`, e));

    const update = events["connection.update"];
    if (update?.qr) {
      s.qr = update.qr;
      // Baileys' default qrTimeout: the first QR lives 60s, later ones 20s
      s.qrExpiresAt = Date.now() + (qrCount++ ? 20_000 : 60_000);
      if (phoneNumber && !pairingRequested && !state.creds.registered) {
        pairingRequested = true;
        try {
          s.pairingCode = await sock.requestPairingCode(phoneNumber.replace(/\D/g, ""));
        } catch (error) {
          pairingRequested = false;
          console.error(`[${id}] pairing code request failed`, error);
        }
      }
    }
    if (update?.connection === "connecting") setStatus(s, "connecting");
    if (update?.connection === "open") {
      s.retries = 0;
      s.qr = s.pairingCode = null;
      s.qrExpiresAt = null;
      s.user = {
        name: sock.user?.name ?? "",
        phoneNumber: sock.user?.id.split(":")[0] ?? "",
      };
      setStatus(s, "connected");
    }
    if (update?.connection === "close") {
      const code = (update.lastDisconnect?.error as { output?: { statusCode?: number } })?.output
        ?.statusCode;
      const paired = Boolean(state.creds.me);
      console.log(`[${id}] connection closed (code ${code ?? "?"}, paired: ${paired})`);
      // Logged out from the phone, or QR/pairing never completed (timed out): drop it, like v4.
      if (code === DisconnectReason.loggedOut || (!paired && code !== DisconnectReason.restartRequired)) {
        await deleteSession(id);
        return;
      }
      // Everything else is transient: keep the credentials and reconnect with backoff.
      setStatus(s, "connecting");
      const delay = code === DisconnectReason.restartRequired ? 0 : Math.min(1000 * 2 ** s.retries, 60_000);
      s.retries++;
      setTimeout(() => {
        if (sessions.get(id)?.sock === sock) connect(id, phoneNumber).catch(console.error);
      }, delay);
    }

    // "notify" = new messages (incl. ones sent from the phone); "append" + fromMe = sent through this gateway
    const upsert = events["messages.upsert"];
    for (const message of upsert?.messages ?? []) {
      if (message.message?.protocolMessage || message.message?.call || CALL_STUBS.includes(message.messageStubType)) continue;
      if (upsert!.type === "notify" || message.key.fromMe) waEvents.emit("message", id, message);
    }

    for (const { key, update: u } of events["messages.update"] ?? []) {
      if (u.status != null) waEvents.emit("receipt", id, key, RECEIPT_STATUSES[u.status] ?? "error");
    }

    for (const c of events.call ?? []) {
      const call = await persistCall(id, sock, c).catch((e) => console.error(`[${id}] call store failed`, e));
      if (call) waEvents.emit("call", id, call);
    }
    // our Baileys patch: the phone's call log, which has the outcome and duration (see patches/)
    const log = (events as { "call.log"?: CallLogEvent })["call.log"];
    if (log) {
      const call = await persistCallLog(id, sock, log).catch((e) => console.error(`[${id}] call log store failed`, e));
      if (call) waEvents.emit("call", id, call);
    }
  });
};

export const startSession = async (id: string, opts: { phoneNumber?: string } = {}) => {
  if (sessions.has(id)) throw new HTTPException(400, { message: "Session already exist" });
  await db
    .insertInto("wa_sessions")
    .values({ id, created_at: now() })
    .onConflict((oc) => oc.column("id").doNothing())
    .execute();
  await connect(id, opts.phoneNumber);
  return sessions.get(id)!;
};

/** Logs out (if possible) and forgets the session and its credentials. */
export const deleteSession = async (id: string) => {
  const s = sessions.get(id);
  sessions.delete(id);
  if (s) {
    await s.sock.logout().catch(() => {});
    s.sock.end(undefined);
    setStatus(s, "disconnected");
  }
  await db.deleteFrom("wa_auth").where("session_id", "=", id).execute();
  await db.deleteFrom("wa_sessions").where("id", "=", id).execute();
  await deleteInboxData(id);
};

export const getSession = (id: string) => sessions.get(id);

export const listSessions = () => [...sessions.values()];

/** Waits for the first QR (or immediate connect) after starting — used by the v4 /session/start API. */
export const waitForQr = (s: LiveSession, timeoutMs = 30_000) =>
  new Promise<string | null>((resolve) => {
    const started = Date.now();
    const tick = () => {
      if (s.qr || s.status === "connected" || !sessions.has(s.id) || Date.now() - started > timeoutMs) {
        return resolve(s.qr);
      }
      setTimeout(tick, 200);
    };
    tick();
  });

export const getConnectedSocket = (id: string) => {
  const s = sessions.get(id);
  if (!s) throw new HTTPException(400, { message: "Session does not exist" });
  if (s.status !== "connected") throw new HTTPException(400, { message: "Session is not connected" });
  return s.sock;
};

export const loadSessions = async () => {
  const rows = await db.selectFrom("wa_sessions").select("id").execute();
  for (const { id } of rows) connect(id).catch((e) => console.error(`[${id}] failed to start`, e));
  if (rows.length) console.log(`[wa] loading ${rows.length} session(s)`);
};
