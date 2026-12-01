import { randomUUID } from "node:crypto";
import { getConnInfo } from "@hono/node-server/conninfo";
import type { Context } from "hono";
import { db, now } from "./db/index.ts";

const clientIp = (c: Context) => {
  // ponytail: x-forwarded-for is trusted as-is; it is informational here, not used for access control
  const forwarded = c.req.header("x-forwarded-for")?.split(",")[0]?.trim();
  if (forwarded) return forwarded;
  try {
    return getConnInfo(c).remote.address ?? null;
  } catch {
    return null; // not running under @hono/node-server (tests)
  }
};

/**
 * Records who did what. `actor` defaults to whoever the auth middleware identified
 * (dashboard user email, or "API key: <name>"). Never fails the request.
 */
export const audit = async (c: Context, action: string, target: string | null = null, actor?: string) => {
  try {
    await db
      .insertInto("audit_log")
      .values({
        id: randomUUID(),
        actor: actor ?? (c.get("actor" as never) as string | undefined) ?? "unknown",
        action,
        target,
        ip: clientIp(c),
        created_at: now(),
      })
      .execute();
  } catch (error) {
    console.error("[audit] write failed:", error);
  }
};
