import type { Kysely } from "kysely";
import type { Migration } from "kysely/migration";

// Written with the schema builder only, so the same migrations run on SQLite and Postgres.
// Timestamps are ISO-8601 text on both dialects.
export const migrations: Record<string, Migration> = {
  "001_init": {
    async up(db: Kysely<any>) {
      await db.schema
        .createTable("users")
        .addColumn("id", "text", (c) => c.primaryKey())
        .addColumn("email", "text", (c) => c.notNull().unique())
        .addColumn("name", "text", (c) => c.notNull())
        .addColumn("password_hash", "text", (c) => c.notNull())
        .addColumn("role", "text", (c) => c.notNull())
        .addColumn("created_at", "text", (c) => c.notNull())
        .execute();

      await db.schema
        .createTable("auth_sessions")
        .addColumn("id", "text", (c) => c.primaryKey())
        .addColumn("user_id", "text", (c) =>
          c.notNull().references("users.id").onDelete("cascade"),
        )
        .addColumn("expires_at", "text", (c) => c.notNull())
        .execute();

      await db.schema
        .createTable("api_keys")
        .addColumn("id", "text", (c) => c.primaryKey())
        .addColumn("name", "text", (c) => c.notNull())
        .addColumn("key_hash", "text", (c) => c.notNull().unique())
        .addColumn("key_hint", "text", (c) => c.notNull())
        .addColumn("created_by", "text", (c) =>
          c.references("users.id").onDelete("set null"),
        )
        .addColumn("last_used_at", "text")
        .addColumn("created_at", "text", (c) => c.notNull())
        .execute();

      await db.schema
        .createTable("wa_sessions")
        .addColumn("id", "text", (c) => c.primaryKey())
        .addColumn("created_at", "text", (c) => c.notNull())
        .execute();

      // Same shape as v4's auth_store so old credentials import 1:1.
      await db.schema
        .createTable("wa_auth")
        .addColumn("session_id", "text", (c) => c.notNull())
        .addColumn("id", "text", (c) => c.notNull())
        .addColumn("category", "text", (c) => c.notNull())
        .addColumn("value", "text", (c) => c.notNull())
        .addPrimaryKeyConstraint("wa_auth_pk", ["session_id", "id"])
        .execute();
    },
  },

  "002_webhooks": {
    async up(db: Kysely<any>) {
      // session_id is deliberately not a FK: a webhook outlives its session being deleted and re-linked.
      await db.schema
        .createTable("webhooks")
        .addColumn("id", "text", (c) => c.primaryKey())
        .addColumn("session_id", "text") // null = all sessions
        .addColumn("url", "text", (c) => c.notNull())
        .addColumn("events", "text", (c) => c.notNull()) // JSON array
        .addColumn("secret", "text", (c) => c.notNull())
        .addColumn("enabled", "integer", (c) => c.notNull().defaultTo(1))
        .addColumn("created_at", "text", (c) => c.notNull())
        .execute();

      await db.schema
        .createTable("webhook_deliveries")
        .addColumn("id", "text", (c) => c.primaryKey())
        .addColumn("webhook_id", "text", (c) => c.notNull().references("webhooks.id").onDelete("cascade"))
        .addColumn("event", "text", (c) => c.notNull())
        .addColumn("payload", "text", (c) => c.notNull())
        .addColumn("status", "text", (c) => c.notNull()) // pending | success | failed
        .addColumn("attempts", "integer", (c) => c.notNull().defaultTo(0))
        .addColumn("next_attempt_at", "text")
        .addColumn("response_status", "integer")
        .addColumn("response_body", "text")
        .addColumn("error", "text")
        .addColumn("duration_ms", "integer")
        .addColumn("created_at", "text", (c) => c.notNull())
        .addColumn("updated_at", "text", (c) => c.notNull())
        .execute();
      await db.schema
        .createIndex("webhook_deliveries_due")
        .on("webhook_deliveries")
        .columns(["status", "next_attempt_at"])
        .execute();
      await db.schema
        .createIndex("webhook_deliveries_by_webhook")
        .on("webhook_deliveries")
        .columns(["webhook_id", "created_at"])
        .execute();
    },
  },

  "003_inbox": {
    async up(db: Kysely<any>) {
      // jids are normalised to the phone-number form when the LID mapping is known (see whatsapp/store.ts)
      await db.schema
        .createTable("wa_chats")
        .addColumn("session_id", "text", (c) => c.notNull())
        .addColumn("jid", "text", (c) => c.notNull())
        .addColumn("name", "text")
        .addColumn("unread_count", "integer", (c) => c.notNull().defaultTo(0))
        .addColumn("last_message_at", "integer", (c) => c.notNull().defaultTo(0)) // unix seconds
        .addColumn("last_message", "text")
        .addColumn("last_message_from_me", "integer", (c) => c.notNull().defaultTo(0))
        .addPrimaryKeyConstraint("wa_chats_pk", ["session_id", "jid"])
        .execute();
      await db.schema
        .createIndex("wa_chats_recent")
        .on("wa_chats")
        .columns(["session_id", "last_message_at"])
        .execute();

      await db.schema
        .createTable("wa_messages")
        .addColumn("session_id", "text", (c) => c.notNull())
        .addColumn("chat_jid", "text", (c) => c.notNull())
        .addColumn("id", "text", (c) => c.notNull())
        .addColumn("from_me", "integer", (c) => c.notNull())
        .addColumn("sender_jid", "text")
        .addColumn("sender_name", "text")
        .addColumn("type", "text", (c) => c.notNull())
        .addColumn("text", "text")
        .addColumn("media_kind", "text")
        .addColumn("media_mime", "text")
        .addColumn("media_name", "text")
        .addColumn("status", "text") // own messages: pending | server | delivered | read | played | error
        .addColumn("reactions", "text") // JSON { senderJid: emoji }
        .addColumn("edited", "integer", (c) => c.notNull().defaultTo(0))
        .addColumn("timestamp", "integer", (c) => c.notNull()) // unix seconds
        .addColumn("raw", "text", (c) => c.notNull()) // full WAMessage (BufferJSON) for media download / retries
        .addPrimaryKeyConstraint("wa_messages_pk", ["session_id", "chat_jid", "id"])
        .execute();
      await db.schema
        .createIndex("wa_messages_by_chat")
        .on("wa_messages")
        .columns(["session_id", "chat_jid", "timestamp"])
        .execute();
      await db.schema.createIndex("wa_messages_by_id").on("wa_messages").columns(["session_id", "id"]).execute();

      await db.schema
        .createTable("wa_contacts")
        .addColumn("session_id", "text", (c) => c.notNull())
        .addColumn("jid", "text", (c) => c.notNull())
        .addColumn("name", "text") // saved in the phone's address book
        .addColumn("notify", "text") // the contact's own push name
        .addPrimaryKeyConstraint("wa_contacts_pk", ["session_id", "jid"])
        .execute();
    },
  },

  "004_audit": {
    async up(db: Kysely<any>) {
      await db.schema
        .createTable("audit_log")
        .addColumn("id", "text", (c) => c.primaryKey())
        .addColumn("actor", "text", (c) => c.notNull()) // user name/email or "API key: <name>"; kept as text so it survives deletes
        .addColumn("action", "text", (c) => c.notNull()) // e.g. session.delete
        .addColumn("target", "text")
        .addColumn("ip", "text")
        .addColumn("created_at", "text", (c) => c.notNull())
        .execute();
      await db.schema.createIndex("audit_log_recent").on("audit_log").column("created_at").execute();
    },
  },

  "005_chat_state": {
    async up(db: Kysely<any>) {
      // mirrored from the phone (app state sync); pinned = unix seconds when pinned, 0 = not pinned
      await db.schema.alterTable("wa_chats").addColumn("archived", "integer", (c) => c.notNull().defaultTo(0)).execute();
      await db.schema.alterTable("wa_chats").addColumn("pinned", "integer", (c) => c.notNull().defaultTo(0)).execute();
    },
  },

  "006_user_invites": {
    async up(db: Kysely<any>) {
      // an invited user has password_hash "" (can't sign in) until they open the link and pick a password
      await db.schema.alterTable("users").addColumn("invite_hash", "text").execute();
      await db.schema.alterTable("users").addColumn("invite_expires_at", "text").execute();
    },
  },

  "007_user_sessions": {
    async up(db: Kysely<any>) {
      // which WhatsApp sessions a member may use; admins and the owner see all of them
      await db.schema
        .createTable("user_sessions")
        .addColumn("user_id", "text", (c) => c.notNull().references("users.id").onDelete("cascade"))
        .addColumn("session_id", "text", (c) => c.notNull().references("wa_sessions.id").onDelete("cascade"))
        .addPrimaryKeyConstraint("user_sessions_pk", ["user_id", "session_id"])
        .execute();
      // members saw every session before this; keep it that way until an admin narrows it down
      const members = await db.selectFrom("users").select("id").where("role", "=", "member").execute();
      const sessions = await db.selectFrom("wa_sessions").select("id").execute();
      const rows = members.flatMap((u) => sessions.map((s) => ({ user_id: u.id, session_id: s.id })));
      if (rows.length) await db.insertInto("user_sessions").values(rows).execute();
    },
  },
};
