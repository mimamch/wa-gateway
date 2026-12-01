// Internal API for the dashboard (cookie auth). Typed client: `hc<RestApi>("/rest")` in apps/web.
import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { csrf } from "hono/csrf";
import { HTTPException } from "hono/http-exception";
import QRCode from "qrcode";
import { z } from "zod";
import { hashPassword, verifyPassword } from "../auth/crypto.ts";
import {
  createApiKey,
  endLoginSession,
  getCurrentUser,
  requireAdmin,
  requireUser,
  startLoginSession,
  type AuthEnv,
} from "../auth/index.ts";
import { db, now } from "../db/index.ts";
import { deleteSession, getSession, listSessions, startSession, type LiveSession } from "../whatsapp/manager.ts";
import { validate } from "./validate.ts";
import { webhooksRest } from "./webhooks.ts";

const email = z.string().trim().toLowerCase().email();
const password = z.string().min(8, "Password must be at least 8 characters");
const name = z.string().trim().min(1).max(100);

const sessionView = async (s: LiveSession, withQr = false) => ({
  id: s.id,
  status: s.status,
  user: s.user,
  pairingCode: withQr ? s.pairingCode : null,
  qr: withQr && s.qr && s.status !== "connected" ? await QRCode.toDataURL(s.qr, { margin: 1, width: 280 }) : null,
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
    await startLoginSession(c, id);
    return c.json({ ok: true });
  })
  .post("/login", validate("json", z.object({ email, password: z.string() })), async (c) => {
    // ponytail: no login rate limiting yet; scrypt cost slows brute force. Add per-IP limiter before public exposure at scale.
    const p = c.req.valid("json");
    const user = await db.selectFrom("users").selectAll().where("email", "=", p.email).executeTakeFirst();
    if (!user || !(await verifyPassword(p.password, user.password_hash))) {
      throw new HTTPException(401, { message: "Invalid email or password" });
    }
    await startLoginSession(c, user.id);
    return c.json({ ok: true });
  })
  .post("/logout", async (c) => {
    await endLoginSession(c);
    return c.json({ ok: true });
  })

  /* --------------------------- logged in ---------------------------- */
  .use(requireUser)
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
      return c.json(await sessionView(await startSession(p.id, { phoneNumber: p.phoneNumber }), true));
    },
  )
  .get("/sessions/:id", async (c) => c.json(await sessionView(findSession(c.req.param("id")), true)))
  .delete("/sessions/:id", async (c) => {
    await deleteSession(findSession(c.req.param("id")).id);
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
    await db
      .insertInto("api_keys")
      .values({
        id: randomUUID(),
        name: c.req.valid("json").name,
        key_hash,
        key_hint,
        created_by: c.get("user").id,
        last_used_at: null,
        created_at: now(),
      })
      .execute();
    return c.json({ key }); // shown once; only the hash is stored
  })
  .delete("/api-keys/:id", requireAdmin, async (c) => {
    await db.deleteFrom("api_keys").where("id", "=", c.req.param("id")).execute();
    return c.json({ ok: true });
  })

  /* ------------------------------ users ----------------------------- */
  .get("/users", requireAdmin, async (c) =>
    c.json(
      await db
        .selectFrom("users")
        .select(["id", "email", "name", "role", "created_at"])
        .orderBy("created_at")
        .execute(),
    ),
  )
  .post(
    "/users",
    requireAdmin,
    validate("json", z.object({ name, email, password, role: z.enum(["admin", "member"]) })),
    async (c) => {
      const p = c.req.valid("json");
      if (await db.selectFrom("users").select("id").where("email", "=", p.email).executeTakeFirst()) {
        throw new HTTPException(409, { message: "Email is already used" });
      }
      await db
        .insertInto("users")
        .values({
          id: randomUUID(),
          name: p.name,
          email: p.email,
          password_hash: await hashPassword(p.password),
          role: p.role,
          created_at: now(),
        })
        .execute();
      return c.json({ ok: true });
    },
  )
  .delete("/users/:id", requireAdmin, async (c) => {
    const target = await db.selectFrom("users").select(["id", "role"]).where("id", "=", c.req.param("id")).executeTakeFirst();
    if (!target) throw new HTTPException(404, { message: "User not found" });
    if (target.role === "owner") throw new HTTPException(400, { message: "The owner cannot be removed" });
    if (target.id === c.get("user").id) throw new HTTPException(400, { message: "You cannot remove yourself" });
    await db.deleteFrom("users").where("id", "=", target.id).execute();
    return c.json({ ok: true });
  })

  .route("/webhooks", webhooksRest);

export type RestApi = typeof rest;
