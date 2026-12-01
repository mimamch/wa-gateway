import fs from "node:fs";
import path from "node:path";
import SQLite from "better-sqlite3";
import { Kysely, PostgresDialect, SqliteDialect } from "kysely";
import { Migrator } from "kysely/migration";
import pg from "pg";
import { env } from "../env.ts";
import { migrations } from "./migrations.ts";

export type Role = "owner" | "admin" | "member";

export interface DB {
  users: {
    id: string;
    email: string;
    name: string;
    password_hash: string;
    role: Role;
    created_at: string;
  };
  auth_sessions: { id: string; user_id: string; expires_at: string };
  api_keys: {
    id: string;
    name: string;
    key_hash: string;
    key_hint: string;
    created_by: string | null;
    last_used_at: string | null;
    created_at: string;
  };
  wa_sessions: { id: string; created_at: string };
  wa_auth: { session_id: string; id: string; category: string; value: string };
  webhooks: {
    id: string;
    session_id: string | null;
    url: string;
    events: string;
    secret: string;
    enabled: number;
    created_at: string;
  };
  webhook_deliveries: {
    id: string;
    webhook_id: string;
    event: string;
    payload: string;
    status: "pending" | "success" | "failed";
    attempts: number;
    next_attempt_at: string | null;
    response_status: number | null;
    response_body: string | null;
    error: string | null;
    duration_ms: number | null;
    created_at: string;
    updated_at: string;
  };
}

const openSqlite = () => {
  fs.mkdirSync(env.DATA_DIR, { recursive: true });
  const file = new SQLite(path.join(env.DATA_DIR, "database.db"));
  file.pragma("journal_mode = WAL");
  file.pragma("foreign_keys = ON");
  return file;
};

export const dialectName = env.DATABASE_URL ? "postgres" : "sqlite";

export const db = new Kysely<DB>({
  dialect: env.DATABASE_URL
    ? new PostgresDialect({
        pool: new pg.Pool({ connectionString: env.DATABASE_URL }),
      })
    : new SqliteDialect({ database: openSqlite() }),
});

export const migrate = async () => {
  const { error, results } = await new Migrator({
    db,
    provider: { getMigrations: async () => migrations },
  }).migrateToLatest();
  for (const r of results ?? []) console.log(`[db] migration ${r.migrationName}: ${r.status}`);
  if (error) throw error;
};

export const now = () => new Date().toISOString();
