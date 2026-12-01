// Dashboard API for webhooks (mounted under /rest, admin only).
import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { randomToken } from "../auth/crypto.ts";
import { requireAdmin, type AuthEnv } from "../auth/index.ts";
import { audit } from "../audit.ts";
import { db, now } from "../db/index.ts";
import { deliverDue, enqueue, WEBHOOK_EVENTS } from "../webhook.ts";
import { validate } from "./validate.ts";

const webhookInput = z.object({
  url: z.string().url().refine((u) => /^https?:\/\//.test(u), "URL must start with http:// or https://"),
  sessionId: z.string().min(1).nullable(),
  events: z.array(z.enum(WEBHOOK_EVENTS)).min(1, "Pick at least one event"),
  enabled: z.boolean(),
});

const findWebhook = async (id: string) => {
  const hook = await db.selectFrom("webhooks").selectAll().where("id", "=", id).executeTakeFirst();
  if (!hook) throw new HTTPException(404, { message: "Webhook not found" });
  return hook;
};

const view = (h: Awaited<ReturnType<typeof findWebhook>>) => ({
  id: h.id,
  url: h.url,
  sessionId: h.session_id,
  events: JSON.parse(h.events) as (typeof WEBHOOK_EVENTS)[number][],
  secret: h.secret,
  enabled: Boolean(h.enabled),
  createdAt: h.created_at,
});

export const webhooksRest = new Hono<AuthEnv>()
  .use(requireAdmin)
  .get("/", async (c) => {
    const hooks = await db.selectFrom("webhooks").selectAll().orderBy("created_at").execute();
    return c.json(
      await Promise.all(
        hooks.map(async (h) => ({
          ...view(h),
          lastDelivery:
            (await db
              .selectFrom("webhook_deliveries")
              .select(["status", "response_status", "error", "updated_at"])
              .where("webhook_id", "=", h.id)
              .orderBy("created_at", "desc")
              .limit(1)
              .executeTakeFirst()) ?? null,
        })),
      ),
    );
  })
  .post("/", validate("json", webhookInput), async (c) => {
    const p = c.req.valid("json");
    const id = randomUUID();
    await db
      .insertInto("webhooks")
      .values({
        id,
        session_id: p.sessionId,
        url: p.url,
        events: JSON.stringify(p.events),
        secret: `whsec_${randomToken(24)}`,
        enabled: p.enabled ? 1 : 0,
        created_at: now(),
      })
      .execute();
    await audit(c, "webhook.create", p.url);
    return c.json(view(await findWebhook(id)));
  })
  .put("/:id", validate("json", webhookInput), async (c) => {
    const p = c.req.valid("json");
    const { id } = await findWebhook(c.req.param("id"));
    await db
      .updateTable("webhooks")
      .set({ session_id: p.sessionId, url: p.url, events: JSON.stringify(p.events), enabled: p.enabled ? 1 : 0 })
      .where("id", "=", id)
      .execute();
    await audit(c, p.enabled ? "webhook.update" : "webhook.disable", p.url);
    if (p.enabled) void deliverDue(); // flush anything queued while it was disabled
    return c.json(view(await findWebhook(id)));
  })
  .delete("/:id", async (c) => {
    const hook = await findWebhook(c.req.param("id"));
    await db.deleteFrom("webhooks").where("id", "=", hook.id).execute();
    await audit(c, "webhook.delete", hook.url);
    return c.json({ ok: true });
  })
  .post("/:id/test", async (c) => {
    const hook = await findWebhook(c.req.param("id"));
    await enqueue([hook.id], "webhook.test", hook.session_id ?? "*", {
      message: "Test event from WA Gateway. Verify x-wag-signature with your signing secret.",
    });
    return c.json({ ok: true });
  })
  .get("/:id/deliveries", async (c) => {
    const { id } = await findWebhook(c.req.param("id"));
    return c.json(
      await db
        .selectFrom("webhook_deliveries")
        .selectAll()
        .where("webhook_id", "=", id)
        .orderBy("created_at", "desc")
        .limit(50)
        .execute(),
    );
  })
  .post("/:id/deliveries/:deliveryId/retry", async (c) => {
    const { id } = await findWebhook(c.req.param("id"));
    const updated = await db
      .updateTable("webhook_deliveries")
      .set({ status: "pending", attempts: 0, next_attempt_at: now(), updated_at: now() })
      .where("id", "=", c.req.param("deliveryId"))
      .where("webhook_id", "=", id)
      .returning("id")
      .executeTakeFirst();
    if (!updated) throw new HTTPException(404, { message: "Delivery not found" });
    void deliverDue();
    return c.json({ ok: true });
  });
