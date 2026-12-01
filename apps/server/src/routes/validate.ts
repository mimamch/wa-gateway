import { zValidator } from "@hono/zod-validator";
import type { ValidationTargets } from "hono";
import { z, type ZodType } from "zod";

/** zValidator with v4's error shape: 400 { message: "<msg> field '<path>' on <target>" }. */
export const validate = <Target extends keyof ValidationTargets, T extends ZodType>(
  target: Target,
  schema: T,
) =>
  zValidator(target, schema, (result, c) => {
    if (!result.success) {
      const issue = result.error.issues[0];
      return c.json({ message: `${issue?.message} field '${issue?.path.join(".")}' on ${target}` }, 400);
    }
  });

/**
 * Media URLs must be http(s): Baileys treats anything else as a local file path and would
 * read it from the server's disk (e.g. "/etc/passwd" sent as a document).
 */
export const httpUrl = z.string().regex(/^https?:\/\/\S+$/i, "must be an http(s) URL");
