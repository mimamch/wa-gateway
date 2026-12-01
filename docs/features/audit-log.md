# Audit log

**Audit log** (admins only) records sign-ins and every change to the gateway's setup: who did it, when, and from which IP address.

![Audit log](/screenshots/audit-log.webp){.shot}

| Action | Recorded when |
| --- | --- |
| Completed setup | The owner account is created. |
| Signed in / Failed sign-in / Signed out | Someone signs in to the dashboard, with a wrong password, or signs out. |
| Changed password | A user changes their password. |
| Added user / Removed user | |
| Created session / Deleted session | From the dashboard or the API. |
| Created API key / Revoked API key | |
| Added / Updated / Disabled / Deleted webhook | |

Actions done through the [API](/api/) are recorded under the API key's name, like `API key: Order system`. Sending messages is not recorded here; the [inbox](/features/inbox) and [History API](/api/history) cover that.

Search by user, action, target or IP, and use **Load older** to go back in time.

::: tip Real IP addresses
Behind a reverse proxy, forward `X-Forwarded-For` so the log shows the user's address instead of the proxy's. See [Installation](/guide/installation#putting-it-behind-https).
:::
