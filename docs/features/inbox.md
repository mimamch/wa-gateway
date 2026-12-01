<script setup>
import { withBase } from "vitepress";
</script>

# Inbox

The inbox shows every chat of a linked number, like WhatsApp Web, and lets your whole team read and reply from the browser. Updates arrive live: new messages, delivery ticks, reactions and typing indicators appear without refreshing.

![The inbox](/screenshots/inbox-light.webp){.shot}

Pick the number at the top left, then a chat. Every signed-in user, whatever their [role](/features/users), can use the inbox.

## Chat list

- **Search** by name, phone number or group name.
- **Filter** with the tabs: **All**, **Unread**, **Groups** and **Archived**. Archived chats only show under _Archived_, like on the phone.
- **Pinned** chats (📌) stay on top. Pinning and archiving follow the phone.
- The list loads more chats as you scroll.
- **Start a new chat** with the ✎ button next to the search box. Enter any number with its country code; the gateway checks that it's on WhatsApp and opens the chat.

![New chat](/screenshots/inbox-new-chat.webp){.shot}

## Messages

Text, photos, videos, voice notes, documents, stickers, locations, contact cards and polls are shown as you know them from WhatsApp, with:

- **delivery ticks** on your messages (sent, delivered, read);
- **reactions** under a message;
- **edited** and **deleted** messages marked as such;
- **replies** showing the quoted message. Click the quote to jump to it;
- **polls** with live vote counts;
- **locations** that open in Google Maps, and **contact cards** with a button to message that contact.

Photos and documents are downloaded from WhatsApp the first time someone opens them, and kept on your server afterwards.

## Replying

Type in the box at the bottom and press **Enter** (**Shift+Enter** for a new line).

**Attachments**: click 📎, paste an image, or drop a file anywhere on the conversation. Photos (JPEG, PNG, WebP) and videos (MP4) are sent as media with the text as caption; other files are sent as documents. The limit is 64 MB.

### Message actions

Hover over a message (or tap the arrow on touch screens) to open its menu:

![Message actions](/screenshots/inbox-actions.webp){.shot}

| Action | |
| --- | --- |
| **React** | Pick one of the quick emojis. Pick the same one again to remove it. |
| **Reply** | Quotes the message in your reply. |
| **Copy text** | |
| **Edit** | Your own text messages, within 15 minutes of sending. |
| **Delete for everyone** | Your own messages, within 2 days of sending. |

![Replying to a message](/screenshots/inbox-reply.webp){.shot}

Press **Esc** to cancel a reply or an edit.

## Typing and online

When a contact is typing or recording a voice note, the chat shows **typing…** or **recording audio…**, both in the list and in the header. In groups you see who is typing. The header also shows when a contact is **online**.

![Typing indicator](/screenshots/inbox-typing.webp){.shot}

::: info Your number shows as online
WhatsApp only sends typing and online updates to devices that are online themselves. So, like WhatsApp Web, your number shows as **online** to contacts while someone has a chat open in the inbox. It goes back offline about 1½ minutes after the last chat is closed or the browser tab is hidden.
:::

## Chat info

Click the chat's name or the ⓘ button.

- **Contacts**: profile photo, phone number and their _About_ text.
- **Groups**: description, creation date and the member list with owners and admins. Click a member to message them directly.
- **Media**: every photo, video and document shared in the chat.

![Contact info](/screenshots/inbox-info.webp){.shot}

## Read receipts

Opening a chat clears its unread count for everyone on your team, but **does not** send blue ticks to the sender. Set [`INBOX_READ_RECEIPTS=true`](/guide/configuration) if you want the sender to see that you read their message.

## History

When a number is linked, the last [`HISTORY_SYNC_DAYS`](/guide/configuration) days (7 by default) of chats are imported. After that, everything the number sends or receives, also from the phone or the API, is stored. Deleting a session deletes its stored chats.

The same data is available to your apps through the [History API](/api/history).

## On a phone

The inbox works on small screens too: the chat list and the conversation take turns.

<div style="display:flex;gap:16px;flex-wrap:wrap">
  <img :src="withBase('/screenshots/mobile-chats.webp')" alt="Chat list on a phone" class="shot" style="width:260px;margin:0" />
  <img :src="withBase('/screenshots/mobile-chat.webp')" alt="Conversation on a phone" class="shot" style="width:260px;margin:0" />
</div>
