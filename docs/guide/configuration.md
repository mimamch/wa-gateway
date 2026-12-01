# Configuration

WA Gateway is configured with environment variables, set in `docker-compose.yaml` under `environment`. All of them are optional.

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `5001` | HTTP port of the API and dashboard. |
| `DATABASE_URL` | _(empty)_ | Postgres connection URL, e.g. `postgres://user:pass@host:5432/db`. Empty means SQLite at `DATA_DIR/database.db`. |
| `DATA_DIR` | `./data` | Where the SQLite database and inbox media are stored. |
| `MEDIA_DIR` | `./media` | Where media of incoming messages is saved for webhooks. Served publicly at `/media/FILE_NAME`. |
| `HISTORY_SYNC_DAYS` | `7` | Days of chat history imported into the inbox when a number is linked. `0` imports nothing. |
| `INBOX_READ_RECEIPTS` | `false` | When `true`, opening a chat in the inbox sends blue ticks to the sender. |
| `KEY` | _(empty)_ | A fixed API key, accepted next to keys created in the dashboard. Kept for v4 setups; prefer dashboard keys. |
| `WEBHOOK_BASE_URL` | _(empty)_ | The v4-style global webhook. See [Legacy webhook](/features/webhooks#legacy-webhook-v4). |

Example:

```yaml
services:
  wa-gateway:
    image: mimamch/wa-gateway:latest
    environment:
      - HISTORY_SYNC_DAYS=30
      - INBOX_READ_RECEIPTS=true
```

Everything else (numbers, users, API keys, webhooks) is managed in the dashboard and stored in the database.

## Data on disk

| Path | Contents |
| --- | --- |
| `data/database.db` | SQLite database: users, API keys, webhooks, chats, messages and the linked numbers' credentials. |
| `data/inbox-media/` | Photos, videos and documents opened or sent in the inbox. |
| `media/` | Media of incoming messages, saved for webhooks and served at `/media/`. |

::: warning Media is public
Files in `media/` can be downloaded by anyone who knows the file name (it is the message ID). Don't expose the gateway to the internet if that's a problem for you, or clean the folder regularly. Inbox media in `data/inbox-media/` needs a dashboard login.
:::
