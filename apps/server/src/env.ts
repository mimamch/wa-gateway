import { fileURLToPath } from "node:url";
import { z } from "zod";

const emptyAsUndefined = (v: unknown) => (v === "" ? undefined : v);

export const env = z
  .object({
    NODE_ENV: z.enum(["development", "production"]).default("development"),
    PORT: z.coerce.number().default(5001),
    /** SQLite file + other local state. */
    DATA_DIR: z.string().default("./data"),
    /** postgres://user:pass@host:5432/db — leave empty to use SQLite in DATA_DIR. */
    DATABASE_URL: z.preprocess(emptyAsUndefined, z.string().optional()),
    /** Incoming media saved for webhooks, served at /media/*. */
    MEDIA_DIR: z.string().default("./media"),
    /** Set to keep media in an S3-compatible bucket instead of MEDIA_DIR / DATA_DIR/inbox-media. */
    S3_BUCKET: z.preprocess(emptyAsUndefined, z.string().optional()),
    /** e.g. https://<account>.r2.cloudflarestorage.com or http://minio:9000 — empty = AWS S3 in S3_REGION. */
    S3_ENDPOINT: z.preprocess(emptyAsUndefined, z.string().url().optional()),
    S3_REGION: z.preprocess(emptyAsUndefined, z.string().default("us-east-1")),
    S3_ACCESS_KEY_ID: z.preprocess(emptyAsUndefined, z.string().optional()),
    S3_SECRET_ACCESS_KEY: z.preprocess(emptyAsUndefined, z.string().optional()),
    /** v4 API key. Still accepted alongside keys created in the dashboard. */
    KEY: z.string().default(""),
    /** v4 global webhook: POSTs to {WEBHOOK_BASE_URL}/message and /session. */
    WEBHOOK_BASE_URL: z.preprocess(emptyAsUndefined, z.string().url().optional()),
    /** Built dashboard (apps/web/dist). */
    WEB_DIST: z
      .string()
      .default(fileURLToPath(new URL("../../web/dist", import.meta.url))),
    /** Set by `pnpm dev`: browser visits are redirected to the Vite dev server (hot reload). */
    WEB_DEV_URL: z.preprocess(emptyAsUndefined, z.string().url().optional()),
    /** Inbox: how many days of history to import when a number is linked (0 = none). */
    HISTORY_SYNC_DAYS: z.coerce.number().int().min(0).default(7),
    /** Inbox: send blue ticks to the sender when a chat is opened in the dashboard. */
    INBOX_READ_RECEIPTS: z.stringbool().default(false),
    /** Ask GitHub (twice a day) whether a newer stable release exists, for the dashboard's admins. */
    UPDATE_CHECK: z.stringbool().default(true),
    BAILEYS_LOG_LEVEL: z.string().default("silent"),
  })
  .refine((e) => !e.S3_BUCKET || (e.S3_ACCESS_KEY_ID && e.S3_SECRET_ACCESS_KEY), {
    message: "S3_BUCKET needs S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY",
  })
  .parse(process.env);
