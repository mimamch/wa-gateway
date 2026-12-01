# Profile

Get the profile picture and the _About_ text of a contact or group.

```http
POST /profile
content-type: application/json

{ "session": "sales", "target": "6281234567890@s.whatsapp.net" }
```

`target` must be a full JID: `…@s.whatsapp.net` for contacts, `…@g.us` for groups.

```json
{
  "data": {
    "profilePictureUrl": "https://pps.whatsapp.net/v/t61…",
    "status": [{ "id": "6281234567890@s.whatsapp.net", "status": { "status": "Hey there! I am using WhatsApp.", "setAt": "2025-03-01T08:00:00.000Z" } }]
  }
}
```

Fields are `null` when the contact hides them in their privacy settings. Numbers that aren't on WhatsApp return `400 Target is not registered`.
