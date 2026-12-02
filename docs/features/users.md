# Users & roles

Invite your team so everyone signs in with their own account.

![Users](/screenshots/users.webp){.shot}

## Roles

| | Member | Admin | Owner |
| --- | :---: | :---: | :---: |
| Inbox: read and reply | their sessions | all | all |
| Sessions: link and delete numbers | their sessions | all | all |
| Events monitor | their sessions | all | all |
| API keys | | ✓ | ✓ |
| Webhooks | | ✓ | ✓ |
| Users | | ✓ | ✓ |
| Audit log | | ✓ | ✓ |

The **owner** is the account created on the first visit. There is exactly one, and it can't be removed.

## Session access

Admins and the owner see every session. A **member** only sees the sessions they've been given: pick them when inviting, or later via **⋯ → Session access** next to the member. A session a member links themselves is theirs automatically. Sessions they can't access don't show up anywhere for them: not in Sessions, the inbox or the events monitor.

Members who existed before this feature keep access to every session that existed at the time.

## Inviting a user

**Users → Invite user** (admins only): enter their name, email and role (and for a member, their sessions), then send them the invite link. They open it, pick their own password and are signed in. Nobody else ever sees their password.

The link works once and expires after 7 days. It is only shown when it's created; if it gets lost or expires, use **⋯ → New invite link** next to the user (the old link stops working). Until they accept, the user shows as **Invited**.

## Forgotten passwords

An admin uses **⋯ → Reset password** next to the user and sends them the link (same rules as an invite link: once, 7 days). Their current password keeps working until they set a new one; after that, they are signed out on every other device.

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

Use **⋯ → Remove user** next to the user. Their sessions in other browsers end immediately. You can't remove yourself or the owner. For a user who hasn't accepted yet, **Cancel invite** revokes the link.
