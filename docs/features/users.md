# Users & roles

Invite your team so everyone signs in with their own account.

![Users](/screenshots/users.webp){.shot}

## Roles

| | Member | Admin | Owner |
| --- | :---: | :---: | :---: |
| Inbox: read and reply | ✓ | ✓ | ✓ |
| Sessions: link and delete numbers | ✓ | ✓ | ✓ |
| Events monitor | ✓ | ✓ | ✓ |
| API keys | | ✓ | ✓ |
| Webhooks | | ✓ | ✓ |
| Users | | ✓ | ✓ |
| Audit log | | ✓ | ✓ |

The **owner** is the account created on the first visit. There is exactly one, and it can't be removed. All team members see all sessions.

## Inviting a user

**Users → Invite user** (admins only): enter their name, email and role, then send them the invite link. They open it, pick their own password and are signed in. Nobody else ever sees their password.

The link works once and expires after 7 days. It is only shown when it's created; if it gets lost or expires, click **New link** next to the user (the old link stops working). Until they accept, the user shows as **Invited**.

## Forgotten passwords

An admin clicks **Reset password** next to the user and sends them the link (same rules as an invite link: once, 7 days). Their current password keeps working until they set a new one; after that, they are signed out on every other device.

The owner's password can't be reset from the dashboard, since that would let an admin take over the owner account. Run this on the server instead (works for any user):

```sh
# Docker
docker compose exec wa-gateway node apps/server/src/reset-password.ts you@company.com
# from source
pnpm --filter server reset-password you@company.com
```

It prints a `/invite/…` link; open it on your dashboard's address.

## Sign-in lockout

After 10 failed sign-ins for one email within 15 minutes, that email is locked until the 15 minutes are up, even with the right password. A password reset unlocks it right away.

## Removing a user

Click **Remove** next to the user. Their sessions in other browsers end immediately. You can't remove yourself or the owner. For a user who hasn't accepted yet, **Cancel** revokes the invite.
