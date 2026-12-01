import fs from "node:fs";
import SQLite from "better-sqlite3";
import { db, now } from "./index.ts";

// v4 (wa-multi-session SQLiteAdapter) kept credentials here; same key format as wa_auth.
const V4_DB = "./wa_credentials/database.db";

/** One-time import so upgrading from v4 doesn't require re-scanning QR codes. */
export const importV4Credentials = async () => {
  if (process.env.REDIS_URL) {
    console.warn("[v4] REDIS_URL is no longer used; sessions stored in Redis must be re-scanned.");
  }
  if (!fs.existsSync(V4_DB)) return;
  if (await db.selectFrom("wa_auth").select("id").limit(1).executeTakeFirst()) return;

  let rows: { session_id: string; id: string; category: string; value: string }[];
  try {
    const old = new SQLite(V4_DB, { readonly: true, fileMustExist: true });
    rows = old.prepare("SELECT session_id, id, category, value FROM auth_store").all() as typeof rows;
    old.close();
  } catch (error) {
    console.error(`[v4] could not read ${V4_DB}, skipping import:`, error);
    return;
  }
  if (!rows.length) return;

  const sessionIds = [...new Set(rows.map((r) => r.session_id))];
  await db.transaction().execute(async (trx) => {
    for (let i = 0; i < rows.length; i += 500) {
      await trx.insertInto("wa_auth").values(rows.slice(i, i + 500)).execute();
    }
    await trx
      .insertInto("wa_sessions")
      .values(sessionIds.map((id) => ({ id, created_at: now() })))
      .execute();
  });
  console.log(`[v4] imported ${sessionIds.length} session(s) from ${V4_DB}`);
};
