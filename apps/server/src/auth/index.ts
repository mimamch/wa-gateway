import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { createMiddleware } from "hono/factory";
import { HTTPException } from "hono/http-exception";
import { db, now, type DB } from "../db/index.ts";
import { env } from "../env.ts";
import { randomToken, sha256 } from "./crypto.ts";

export type User = Omit<DB["users"], "password_hash" | "invite_hash" | "invite_expires_at">;
export type AuthEnv = { Variables: { user: User; actor: string } };

const COOKIE = "wag_session";
const SESSION_DAYS = 30;
const userColumns = ["users.id", "email", "name", "role", "created_at"] as const;

export const startLoginSession = async (c: Context, userId: string) => {
  const token = randomToken();
  const expires = new Date(Date.now() + SESSION_DAYS * 864e5);
  await db
    .insertInto("auth_sessions")
    .values({ id: sha256(token), user_id: userId, expires_at: expires.toISOString() })
    .execute();
  setCookie(c, COOKIE, token, {
    httpOnly: true,
    sameSite: "Lax",
    secure: new URL(c.req.url).protocol === "https:",
    path: "/",
    expires,
  });
};

export const endLoginSession = async (c: Context) => {
  const token = getCookie(c, COOKIE);
  if (token) await db.deleteFrom("auth_sessions").where("id", "=", sha256(token)).execute();
  deleteCookie(c, COOKIE, { path: "/" });
};

export const getCurrentUser = async (c: Context): Promise<User | undefined> => {
  const token = getCookie(c, COOKIE);
  if (!token) return;
  return db
    .selectFrom("auth_sessions")
    .innerJoin("users", "users.id", "auth_sessions.user_id")
    .select(userColumns)
    .where("auth_sessions.id", "=", sha256(token))
    .where("expires_at", ">", now())
    .executeTakeFirst();
};

export const requireUser = createMiddleware<AuthEnv>(async (c, next) => {
  const user = await getCurrentUser(c);
  if (!user) throw new HTTPException(401, { message: "Unauthorized" });
  c.set("user", user);
  c.set("actor", user.email);
  await next();
});

export const requireAdmin = createMiddleware<AuthEnv>(async (c, next) => {
  if (c.get("user").role === "member") throw new HTTPException(403, { message: "Forbidden" });
  await next();
});

/** API auth: v4 `key` header/query, or `x-api-key`. Accepts env KEY or a dashboard-created key. */
export const requireApiKey = createMiddleware<{ Variables: { actor: string } }>(async (c, next) => {
  const key = c.req.header("key") || c.req.header("x-api-key") || c.req.query("key");
  const name = key ? await apiKeyName(key) : null;
  if (!name) throw new HTTPException(401, { message: "Unauthorized" });
  c.set("actor", `API key: ${name}`);
  await next();
});

/** Name of the matching key (for the audit log), or null when invalid. */
const apiKeyName = async (key: string) => {
  if (env.KEY && sha256(key) === sha256(env.KEY)) return "KEY (env)";
  const row = await db
    .updateTable("api_keys")
    .set({ last_used_at: now() })
    .where("key_hash", "=", sha256(key))
    .returning("name")
    .executeTakeFirst();
  return row?.name ?? null;
};

export const createApiKey = () => {
  const key = `wag_${randomToken(24)}`;
  return { key, key_hash: sha256(key), key_hint: `${key.slice(0, 8)}…${key.slice(-4)}` };
};

const INVITE_DAYS = 7;
/** One-time link token for /invite/<token>: a new user's invite, or a password reset. Only its hash is stored. */
export const newInvite = () => {
  const token = randomToken();
  return { token, invite_hash: sha256(token), invite_expires_at: new Date(Date.now() + INVITE_DAYS * 864e5).toISOString() };
};
