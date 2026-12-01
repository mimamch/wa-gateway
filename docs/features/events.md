# Events monitor

**Events** shows WhatsApp events from every session as they happen, with the exact payloads [webhooks](/features/webhooks) receive. Use it to see what your integration will get before writing a single line of code, or to check why a webhook didn't fire.

![Events monitor](/screenshots/events.webp){.shot}

- Filter by **session** and by **event type**.
- Click a row to see its full JSON payload.
- **Pause** freezes the list while you read; the button shows how many events arrived meanwhile.
- The trash button clears the list.

The server keeps the **last 200 events in memory**, and sends them when you open the page, so recent events are there right away. They are not stored, so a restart clears them.

Incoming media is not downloaded for the monitor, so `media` is always `null` here.
