import fs from "node:fs";
import path from "node:path";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { HTTPException } from "hono/http-exception";
import { logger } from "hono/logger";
import { getMimeType } from "hono/utils/mime";
import { importV4Credentials } from "./db/import-v4.ts";
import { dialectName, migrate } from "./db/index.ts";
import { env } from "./env.ts";
import { messageApi, profileApi, sessionApi } from "./routes/api.ts";
import { docsRoutes } from "./routes/openapi.ts";
import { rest } from "./routes/rest.ts";
import { readFile, usesS3 } from "./storage.ts";
import { registerWebhooks } from "./webhook.ts";
import { loadSessions } from "./whatsapp/manager.ts";

const indexHtmlPath = path.join(env.WEB_DIST, "index.html");
const indexHtml = fs.existsSync(indexHtmlPath)
  ? fs.readFileSync(indexHtmlPath, "utf8")
  : "Dashboard is not built. Run `pnpm build`, or use `pnpm dev` and open http://localhost:5173";

fs.mkdirSync(env.MEDIA_DIR, { recursive: true });
const apiCors = cors();

const app = new Hono()
  .use(logger())
  // CORS for the public API only; the dashboard API is same-origin + cookie.
  .use((c, next) => (c.req.path.startsWith("/rest/") ? next() : apiCors(c, next)))
  .get("/health", (c) => c.json({ status: "ok" }))
  .route("/", docsRoutes)
  .route("/rest", rest)
  .route("/session", sessionApi)
  .route("/message", messageApi)
  .route("/profile", profileApi)
  // Media comes from untrusted senders (e.g. a document named evil.html): never let it run as our origin.
  .use("/media/*", async (c, next) => {
    await next();
    c.header("content-security-policy", "sandbox");
    c.header("x-content-type-options", "nosniff");
  })
  .get("/media/:name{[\\w.-]+}", async (c, next) => {
    if (!usesS3) return next();
    const name = c.req.param("name");
    const data = await readFile(`media/${name}`);
    if (!data) return next(); // files saved before S3 was turned on are still on disk
    return c.body(new Uint8Array(data), 200, { "content-type": getMimeType(name) ?? "application/octet-stream" });
  })
  .use("/media/*", serveStatic({ root: env.MEDIA_DIR, rewriteRequestPath: (p) => p.replace(/^\/media/, "") }))
  .use("/assets/*", serveStatic({ root: env.WEB_DIST }))
  // SPA fallback: any other browser navigation gets the dashboard
  .get("*", (c, next) => {
    if (!c.req.header("accept")?.includes("text/html")) return next();
    return env.WEB_DEV_URL ? c.redirect(env.WEB_DEV_URL + c.req.path) : c.html(indexHtml);
  })
  .notFound((c) => c.json({ message: "Route not found" }, 404))
  .onError((err, c) => {
    if (err instanceof HTTPException) {
      return err.message ? c.json({ message: err.message }, err.status) : err.getResponse();
    }
    console.error("APP ERROR:", err);
    return c.json(
      { message: env.NODE_ENV === "production" ? "Something went wrong, please try again later!" : err.message },
      500,
    );
  });

await migrate();
await importV4Credentials();
registerWebhooks();
await loadSessions();

serve({ fetch: app.fetch, port: env.PORT }, () =>
  console.log(`wa-gateway listening on http://localhost:${env.PORT} (db: ${dialectName})`),
);
