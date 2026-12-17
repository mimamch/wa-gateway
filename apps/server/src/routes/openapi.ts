// OpenAPI 3.1 document for the public API, built from the same zod schemas the validators use.
import { Hono } from "hono";
import { z, type ZodType } from "zod";
import { WEBHOOK_EVENTS } from "../webhook.ts";
import { schemas } from "./api.ts";

const json = (schema: ZodType) => ({ content: { "application/json": { schema: z.toJSONSchema(schema, { io: "input" }) } } });

const errors = {
  "400": { description: "Validation error or session not ready", ...json(z.object({ message: z.string() })) },
  "401": { description: "Missing or invalid API key", ...json(z.object({ message: z.string() })) },
};

const post = (tag: string, summary: string, body: ZodType, description?: string) => ({
  post: { tags: [tag], summary, description, requestBody: { required: true, ...json(body) }, responses: { "200": { description: "OK" }, ...errors } },
});

const sessionParam = { name: "session", in: "path", required: true, schema: { type: "string" } };
const chatParam = {
  name: "chat",
  in: "path",
  required: true,
  description: "Phone number with country code, or a full JID (groups: 1203630…@g.us)",
  schema: { type: "string" },
};

const queryParams = (schema: ZodType) => {
  const { properties = {} } = z.toJSONSchema(schema, { io: "input" }) as { properties?: Record<string, { description?: string }> };
  return Object.entries(properties).map(([name, s]) => ({ name, in: "query", description: s.description, schema: s }));
};

const historyGet = (summary: string, parameters: unknown[], description?: string) => ({
  get: {
    tags: ["History"],
    summary,
    description,
    parameters,
    responses: { "200": { description: "OK" }, "404": { description: "Session not found" }, "401": errors["401"] },
  },
});

const webhookExample = (event: string, data: unknown) => ({
  post: {
    summary: event,
    description: "Signed with `x-wag-signature: sha256=<HMAC-SHA256(raw body, signing secret)>`. Reply 2xx within 10s.",
    requestBody: {
      content: { "application/json": { example: { event, session: "sales-team", timestamp: "2026-12-01T10:21:00.000Z", data } } },
    },
    responses: { "200": { description: "Acknowledged" } },
  },
});

const messageExample = {
  id: "3EB0C4F1A2",
  chat: "628123456789@s.whatsapp.net",
  chat_alt: null,
  from: "628123456789@s.whatsapp.net",
  from_alt: null,
  from_me: false,
  is_group: false,
  push_name: "Budi",
  type: "image",
  text: "Ini fotonya",
  media: { type: "image", file: "3EB0C4F1A2.jpg", url: "/media/3EB0C4F1A2.jpg" },
  timestamp: 1764584460,
};

const callExample = {
  id: "A1B2C3D4E5F6",
  chat: "628123456789@s.whatsapp.net",
  from: "628123456789@s.whatsapp.net",
  from_me: false,
  is_video: false,
  is_group: false,
  status: "ended",
  result: "connected",
  duration: 151,
  timestamp: 1764584460,
  offline: false,
};

export const document = {
  openapi: "3.1.0",
  info: {
    title: "WA Gateway API",
    version: "5",
    description:
      "Send WhatsApp messages from linked sessions. Create API keys in the dashboard (API Keys) and send one in the `key` header.",
  },
  components: { securitySchemes: { apiKey: { type: "apiKey", in: "header", name: "key" } } },
  security: [{ apiKey: [] }],
  tags: [
    { name: "Sessions" },
    { name: "Messages" },
    {
      name: "History",
      description: "Chats and messages stored by the gateway since the session was linked (plus `HISTORY_SYNC_DAYS` of history).",
    },
    { name: "Profile" },
  ],
  paths: {
    "/session": { get: { tags: ["Sessions"], summary: "List sessions", responses: { "200": { description: "OK" }, ...errors } } },
    "/session/start": {
      ...post("Sessions", "Start a session", schemas.session, "Returns `{ qr }` to scan with WhatsApp → Linked devices. Prefer linking from the dashboard."),
    },
    "/session/{session}": {
      get: { tags: ["Sessions"], summary: "Session details", parameters: [sessionParam], responses: { "200": { description: "OK" }, "404": { description: "Not found" }, "401": errors["401"] } },
      delete: { tags: ["Sessions"], summary: "Log out and delete a session", parameters: [sessionParam], responses: { "200": { description: "OK" }, "404": { description: "Not found" }, "401": errors["401"] } },
    },
    "/message/send-text": post("Messages", "Send text", schemas.sendText),
    "/message/send-image": post("Messages", "Send image", schemas.sendImage),
    "/message/send-video": post("Messages", "Send video", schemas.sendVideo),
    "/message/send-document": post("Messages", "Send document", schemas.sendDocument),
    "/message/send-audio": post("Messages", "Send audio / voice note", schemas.sendAudio),
    "/message/send-sticker": post("Messages", "Send sticker", schemas.sendSticker),
    "/message/send-poll": post("Messages", "Send poll", schemas.sendPoll),
    "/session/{session}/chats": historyGet("List chats", [sessionParam, ...queryParams(schemas.chats)]),
    "/session/{session}/chats/{chat}/messages": historyGet(
      "List messages in a chat",
      [sessionParam, chatParam, ...queryParams(schemas.messages)],
      "Newest page first; messages inside a page are oldest → newest. Pass `next_before` back as `before` for the previous page (null when there is none).",
    ),
    "/session/{session}/chats/{chat}/messages/{id}/media": historyGet(
      "Download a message's media",
      [sessionParam, chatParam, { name: "id", in: "path", required: true, schema: { type: "string" } }],
      "Fetched from WhatsApp on first request, then cached. 410 when WhatsApp no longer has the file.",
    ),
    "/profile": post("Profile", "Profile picture & status of a contact", schemas.profile),
  },
  webhooks: Object.fromEntries(
    WEBHOOK_EVENTS.map((event) => [
      event,
      webhookExample(
        event,
        event === "session.status"
          ? { status: "connected" }
          : event === "message.status"
            ? { id: "3EB0C4F1A2", chat: "628123456789@s.whatsapp.net", from_me: true, status: "read" }
            : event === "call"
              ? callExample
              : { ...messageExample, from_me: event === "message.sent" },
      ),
    ]),
  ),
};

const docsHtml = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>WA Gateway API</title>
  </head>
  <body>
    <!-- self-hosted: no Scalar toolbar (share/deploy upload the spec to scalar.com) and no hosted AI agent -->
    <script
      id="api-reference"
      data-url="/openapi.json"
      data-configuration='{"showDeveloperTools":"never","agent":{"disabled":true}}'
    ></script>
    <script src="https://cdn.jsdelivr.net/npm/@scalar/api-reference@1.78.1"></script>
  </body>
</html>`;

export const docsRoutes = new Hono()
  .get("/openapi.json", (c) => c.json(document))
  .get("/docs", (c) => c.html(docsHtml));
