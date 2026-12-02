// Internal API for the dashboard (cookie auth). Typed client: `hc<RestApi>("/rest")` in apps/web.
import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { csrf } from "hono/csrf";
import { streamSSE } from "hono/streaming";
import { HTTPException } from "hono/http-exception";
import QRCode from "qrcode";
import { z } from "zod";
import { hashPassword, randomToken, sha256, verifyPassword } from "../auth/crypto.ts";
import {
  createApiKey,
  endLoginSession,
  getCurrentUser,
  requireAdmin,
  requireUser,
  startLoginSession,
  type AuthEnv,
} from "../auth/index.ts";
import { audit } from "../audit.ts";
import { db, now } from "../db/index.ts";
import { deleteSession, getSession, listSessions, startSession, type LiveSession } from "../whatsapp/manager.ts";
import { monitor, recentEvents, type MonitorEvent } from "../webhook.ts";
import { validate } from "./validate.ts";
import { webhooksRest } from "./webhooks.ts";
import { inboxRest } from "./inbox.ts";

const email = z.string().trim().toLowerCase().email();
const password = z.string().min(8, "Password must be at least 8 characters");
const name = z.string().trim().min(1).max(100);

const INVITE_DAYS = 7;
/** Fresh invite token for a pending user; only its hash is stored, so the link can be shown once. */
const newInvite = () => {
  const token = randomToken();
  return { token, invite_hash: sha256(token), invite_expires_at: new Date(Date.now() + INVITE_DAYS * 864e5).toISOString() };
};
const findInvite = async (token: string) => {
  const user = await db
    .selectFrom("users")
    .select(["id", "name", "email"])
    .where("invite_hash", "=", sha256(token))
    .where("invite_expires_at", ">", now())
    .executeTakeFirst();
  if (!user) throw new HTTPException(404, { message: "This invite link is invalid or has expired" });
  return user;
};

const sessionView = async (s: LiveSession, withQr = false) => ({
  id: s.id,
  status: s.status,
  user: s.user,
  pairingCode: withQr ? s.pairingCode : null,
  qr: withQr && s.qr && s.status !== "connected" ? await QRCode.toDataURL(s.qr, { margin: 1, width: 280 }) : null,
  // seconds, computed here so the browser's clock doesn't matter
  qrExpiresIn: withQr && s.qrExpiresAt ? Math.max(0, Math.round((s.qrExpiresAt - Date.now()) / 1000)) : null,
});

const findSession = (id: string) => {
  const s = getSession(id);
  if (!s) throw new HTTPException(404, { message: "Session not found" });
  return s;
};

export const rest = new Hono<AuthEnv>()
  .use(csrf())

  /* ------------------------------ auth ------------------------------ */
  .get("/status", async (c) => {
    const anyUser = await db.selectFrom("users").select("id").limit(1).executeTakeFirst();
    return c.json({ setupRequired: !anyUser, user: (await getCurrentUser(c)) ?? null });
  })
  .post("/setup", validate("json", z.object({ name, email, password })), async (c) => {
    const p = c.req.valid("json");
    const id = randomUUID();
    const password_hash = await hashPassword(p.password);
    // Only the very first user can be created here; the transaction closes the race between two tabs.
    const created = await db.transaction().execute(async (trx) => {
      if (await trx.selectFrom("users").select("id").limit(1).executeTakeFirst()) return false;
      await trx
        .insertInto("users")
        .values({ id, name: p.name, email: p.email, password_hash, role: "owner", created_at: now() })
        .execute();
      return true;
    });
    if (!created) throw new HTTPException(409, { message: "Setup already completed" });
    await audit(c, "auth.setup", null, p.email);
    await startLoginSession(c, id);
    return c.json({ ok: true });
  })
  .post("/login", validate("json", z.object({ email, password: z.string() })), async (c) => {
    // ponytail: no login rate limiting yet; scrypt cost slows brute force. Add per-IP limiter before public exposure at scale.
    const p = c.req.valid("json");
    const user = await db.selectFrom("users").selectAll().where("email", "=", p.email).executeTakeFirst();
    if (!user || !(await verifyPassword(p.password, user.password_hash))) {
      await audit(c, "auth.login_failed", null, p.email);
      throw new HTTPException(401, { message: "Invalid email or password" });
    }
    await audit(c, "auth.login", null, user.email);
    await startLoginSession(c, user.id);
    return c.json({ ok: true });
  })
  .post("/logout", async (c) => {
    const user = await getCurrentUser(c);
    if (user) await audit(c, "auth.logout", null, user.email);
    await endLoginSession(c);
    return c.json({ ok: true });
  })
  .get("/invite/:token", async (c) => {
    const { name, email } = await findInvite(c.req.param("token"));
    return c.json({ name, email });
  })
  .post("/invite/:token", validate("json", z.object({ password })), async (c) => {
    const user = await findInvite(c.req.param("token"));
    await db
      .updateTable("users")
      .set({ password_hash: await hashPassword(c.req.valid("json").password), invite_hash: null, invite_expires_at: null })
      .where("id", "=", user.id)
      .execute();
    await audit(c, "user.invite_accept", null, user.email);
    await startLoginSession(c, user.id);
    return c.json({ ok: true });
  })

  /* --------------------------- logged in ---------------------------- */
  .use(requireUser)
  .patch("/me", validate("json", z.object({ name })), async (c) => {
    const me = c.get("user");
    const { name } = c.req.valid("json");
    await db.updateTable("users").set({ name }).where("id", "=", me.id).execute();
    await audit(c, "user.rename", `${me.name} → ${name}`);
    return c.json({ ok: true });
  })
  .post(
    "/me/password",
    validate("json", z.object({ currentPassword: z.string(), newPassword: password })),
    async (c) => {
      const p = c.req.valid("json");
      const me = c.get("user");
      const row = await db.selectFrom("users").select("password_hash").where("id", "=", me.id).executeTakeFirstOrThrow();
      if (!(await verifyPassword(p.currentPassword, row.password_hash))) {
        throw new HTTPException(400, { message: "Current password is wrong" });
      }
      await db.updateTable("users").set({ password_hash: await hashPassword(p.newPassword) }).where("id", "=", me.id).execute();
      await audit(c, "user.password_change", me.email);
      return c.json({ ok: true });
    },
  )

  /* --------------------------- WA sessions -------------------------- */
  .get("/sessions", async (c) =>
    c.json(await Promise.all(listSessions().sort((a, b) => a.id.localeCompare(b.id)).map((s) => sessionView(s)))),
  )
  .post(
    "/sessions",
    validate(
      "json",
      z.object({
        id: z.string().regex(/^[\w-]{1,64}$/, "Use letters, numbers, - or _ (max 64)"),
        phoneNumber: z.string().regex(/^\+?[\d\s-]{8,20}$/, "Invalid phone number").optional(),
      }),
    ),
    async (c) => {
      const p = c.req.valid("json");
      const s = await startSession(p.id, { phoneNumber: p.phoneNumber });
      await audit(c, "session.create", p.id);
      return c.json(await sessionView(s, true));
    },
  )
  .get("/sessions/:id", async (c) => c.json(await sessionView(findSession(c.req.param("id")), true)))
  .delete("/sessions/:id", async (c) => {
    const { id } = findSession(c.req.param("id"));
    await deleteSession(id);
    await audit(c, "session.delete", id);
    return c.json({ ok: true });
  })

  /* ----------------------------- API keys --------------------------- */
  .get("/api-keys", requireAdmin, async (c) =>
    c.json(
      await db
        .selectFrom("api_keys")
        .leftJoin("users", "users.id", "api_keys.created_by")
        .select([
          "api_keys.id",
          "api_keys.name",
          "key_hint",
          "last_used_at",
          "api_keys.created_at",
          "users.name as created_by_name",
        ])
        .orderBy("api_keys.created_at", "desc")
        .execute(),
    ),
  )
  .post("/api-keys", requireAdmin, validate("json", z.object({ name })), async (c) => {
    const { key, key_hash, key_hint } = createApiKey();
    const { name } = c.req.valid("json");
    await db
      .insertInto("api_keys")
      .values({
        id: randomUUID(),
        name,
        key_hash,
        key_hint,
        created_by: c.get("user").id,
        last_used_at: null,
        created_at: now(),
      })
      .execute();
    await audit(c, "api_key.create", name);
    return c.json({ key }); // shown once; only the hash is stored
  })
  .delete("/api-keys/:id", requireAdmin, async (c) => {
    const row = await db.deleteFrom("api_keys").where("id", "=", c.req.param("id")).returning("name").executeTakeFirst();
    if (row) await audit(c, "api_key.delete", row.name);
    return c.json({ ok: true });
  })

  /* ------------------------------ users ----------------------------- */
  .get("/users", requireAdmin, async (c) =>
    c.json(
      await db
        .selectFrom("users")
        .select(["id", "email", "name", "role", "created_at", "password_hash", "invite_expires_at"])
        .orderBy("created_at")
        .execute()
        .then((rows) =>
          rows.map(({ password_hash, invite_expires_at, ...u }) => ({
            ...u,
            // null = active; otherwise when the pending invite expires
            invite: password_hash ? null : { expiresAt: invite_expires_at },
          })),
        ),
    ),
  )
  .post(
    "/users",
    requireAdmin,
    validate("json", z.object({ name, email, role: z.enum(["admin", "member"]) })),
    async (c) => {
      const p = c.req.valid("json");
      if (await db.selectFrom("users").select("id").where("email", "=", p.email).executeTakeFirst()) {
        throw new HTTPException(409, { message: "Email is already used" });
      }
      const { token, ...invite } = newInvite();
      await db
        .insertInto("users")
        .values({ id: randomUUID(), name: p.name, email: p.email, password_hash: "", role: p.role, created_at: now(), ...invite })
        .execute();
      await audit(c, "user.invite", `${p.email} (${p.role})`);
      return c.json({ token });
    },
  )
  /** New link for a pending invite (lost or expired); the old one stops working. */
  .post("/users/:id/invite", requireAdmin, async (c) => {
    const { token, ...invite } = newInvite();
    const row = await db
      .updateTable("users")
      .set(invite)
      .where("id", "=", c.req.param("id"))
      .where("password_hash", "=", "")
      .returning("email")
      .executeTakeFirst();
    if (!row) throw new HTTPException(404, { message: "No pending invite for this user" });
    await audit(c, "user.invite", row.email);
    return c.json({ token });
  })
  .delete("/users/:id", requireAdmin, async (c) => {
    const target = await db.selectFrom("users").select(["id", "email", "role"]).where("id", "=", c.req.param("id")).executeTakeFirst();
    if (!target) throw new HTTPException(404, { message: "User not found" });
    if (target.role === "owner") throw new HTTPException(400, { message: "The owner cannot be removed" });
    if (target.id === c.get("user").id) throw new HTTPException(400, { message: "You cannot remove yourself" });
    await db.deleteFrom("users").where("id", "=", target.id).execute();
    await audit(c, "user.delete", target.email);
    return c.json({ ok: true });
  })

  /* ------------------------------ monitor --------------------------- */
  /** SSE: the last events first, then live ones as they happen. */
  .get("/monitor", (c) => {
    c.header("x-accel-buffering", "no"); // nginx would otherwise hold events back
    return streamSSE(c, async (stream) => {
      const send = (e: MonitorEvent) => void stream.writeSSE({ event: "event", id: String(e.id), data: JSON.stringify(e) });
      recentEvents.forEach(send);
      monitor.on("event", send);
      stream.onAbort(() => void monitor.off("event", send));
      while (!stream.aborted) {
        await stream.writeSSE({ event: "ping", data: "" });
        await stream.sleep(25_000);
      }
    });
  })

  /* ------------------------------ audit ----------------------------- */
  .get(
    "/audit",
    requireAdmin,
    validate("query", z.object({ q: z.string().trim().max(100).optional(), before: z.string().optional() })),
    async (c) => {
      const { q, before } = c.req.valid("query");
      let query = db.selectFrom("audit_log").selectAll().orderBy("created_at", "desc").limit(100);
      if (before) query = query.where("created_at", "<", before); // ponytail: entries sharing the boundary millisecond can be skipped
      if (q) {
        const like = `%${q.toLowerCase()}%`;
        query = query.where((eb) =>
          eb.or((["actor", "action", "target", "ip"] as const).map((col) => eb(eb.fn("lower", [col]), "like", like))),
        );
      }
      return c.json(await query.execute());
    },
  )

  .route("/webhooks", webhooksRest)
  .route("/inbox", inboxRest);

export type RestApi = typeof rest;
