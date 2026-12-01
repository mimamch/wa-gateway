import { zValidator } from "@hono/zod-validator";
import type { ValidationTargets } from "hono";
import type { ZodType } from "zod";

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
