// Password reset link for any user, the owner included: `node apps/server/src/reset-password.ts you@company.com`
import { newInvite } from "./auth/index.ts";
import { db, migrate } from "./db/index.ts";
import { env } from "./env.ts";

const email = process.argv[2]?.trim().toLowerCase();
if (!email) {
  console.error("Usage: node apps/server/src/reset-password.ts <email>");
  process.exit(1);
}
await migrate();
const { token, ...invite } = newInvite();
const user = await db.updateTable("users").set(invite).where("email", "=", email).returning("name").executeTakeFirst();
await db.destroy();
if (!user) {
  console.error(`No user with email ${email}`);
  process.exit(1);
}
console.log(`Reset link for ${user.name} (valid 7 days, works once). Open it on your dashboard's address:
  /invite/${token}
  e.g. http://localhost:${env.PORT}/invite/${token}`);
