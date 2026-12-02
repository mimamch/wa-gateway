import { getAggregateVotesInPollMessage, getContentType, normalizeMessageContent, type proto, type WAMessage } from "baileys";

type Content = proto.IMessage | null | undefined;

/** Unwraps ephemeral / view-once / edited wrappers. */
export const contentOf = (message: Content) => normalizeMessageContent(message);

export const messageText = (message: Content) => {
  const msg = contentOf(message);
  return (
    msg?.conversation ||
    msg?.extendedTextMessage?.text ||
    msg?.imageMessage?.caption ||
    msg?.videoMessage?.caption ||
    msg?.documentMessage?.caption ||
    msg?.contactMessage?.displayName ||
    msg?.locationMessage?.comment ||
    msg?.liveLocationMessage?.caption ||
    msg?.reactionMessage?.text ||
    msg?.pollCreationMessage?.name ||
    msg?.pollCreationMessageV3?.name ||
    null
  );
};

/** "text", "image", "video", "audio", "document", "sticker", "location", "contact", "pollCreation", … */
export const messageType = (message: Content) => {
  const type = getContentType(contentOf(message));
  if (!type) return "unknown";
  if (type === "conversation" || type === "extendedTextMessage") return "text";
  if (type === "documentWithCaptionMessage") return "document";
  return type.replace(/Message(V\d)?$/, ""); // imageMessage → image, pollCreationMessageV3 → pollCreation
};

const MEDIA_KINDS = ["image", "video", "audio", "document", "sticker"] as const;
export type MediaKind = (typeof MEDIA_KINDS)[number];

/** Media metadata (no download). */
export const mediaInfo = (message: Content) => {
  const msg = contentOf(message);
  for (const kind of MEDIA_KINDS) {
    const m = msg?.[`${kind}Message`];
    if (m) {
      const fileName = kind === "document" ? (m as proto.Message.IDocumentMessage).fileName ?? null : null;
      return { kind, mimetype: m.mimetype ?? "application/octet-stream", fileName };
    }
  }
  return null;
};

const EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "video/mp4": "mp4",
  "audio/ogg; codecs=opus": "ogg",
  "audio/mpeg": "mp3",
  "audio/mp4": "m4a",
  "application/pdf": "pdf",
};

export const extensionFor = (mimetype: string, fileName: string | null) =>
  fileName?.includes(".") ? fileName.split(".").pop()! : EXT[mimetype] ?? mimetype.split("/")[1]?.split(";")[0] ?? "bin";

export type ReceiptStatus = "error" | "pending" | "server" | "delivered" | "read" | "played";
/** index = proto.WebMessageInfo.Status (ERROR, PENDING, SERVER_ACK, DELIVERY_ACK, READ, PLAYED); also the rank order */
export const RECEIPT_STATUSES: ReceiptStatus[] = ["error", "pending", "server", "delivered", "read", "played"];

/* ------------------------- structured content for the inbox ------------------------- */

const contextInfoOf = (msg: proto.IMessage | undefined) => {
  const type = getContentType(msg);
  const inner = type && msg?.[type];
  return inner && typeof inner === "object" ? ((inner as { contextInfo?: proto.IContextInfo }).contextInfo ?? null) : null;
};

/** Name and phone numbers from a vCard (WhatsApp puts the number in TEL lines, often with waid=). */
export const vcardInfo = (vcard: string | null | undefined, displayName?: string | null) => ({
  name: displayName || vcard?.match(/^FN[^:]*:(.*)$/m)?.[1]?.trim() || "Contact",
  phones: [...(vcard ?? "").matchAll(/^(?:item\d+\.)?TEL[^:]*:(.*)$/gm)].map((m) => m[1]!.trim()),
});

/** Reply context, location, contact cards and polls; everything the bubble needs beyond text + media. */
export const messageExtra = (m: WAMessage) => {
  const msg = contentOf(m.message);
  const ctx = contextInfoOf(msg);
  const loc = msg?.locationMessage ?? msg?.liveLocationMessage;
  const poll = msg?.pollCreationMessage ?? msg?.pollCreationMessageV2 ?? msg?.pollCreationMessageV3;
  return {
    mentions: ctx?.mentionedJid ?? [],
    quoted: ctx?.stanzaId ? { id: ctx.stanzaId, participant: ctx.participant ?? null, message: ctx.quotedMessage ?? null } : null,
    location: loc
      ? {
          latitude: loc.degreesLatitude ?? 0,
          longitude: loc.degreesLongitude ?? 0,
          name: msg?.locationMessage?.name ?? null,
          address: msg?.locationMessage?.address ?? null,
        }
      : null,
    contacts: msg?.contactMessage
      ? [vcardInfo(msg.contactMessage.vcard, msg.contactMessage.displayName)]
      : msg?.contactsArrayMessage
        ? (msg.contactsArrayMessage.contacts ?? []).map((c) => vcardInfo(c.vcard, c.displayName))
        : null,
    poll: poll
      ? {
          name: poll.name ?? "",
          multiple: poll.selectableOptionsCount !== 1, // 0 = any number of options
          options: getAggregateVotesInPollMessage({ message: msg, pollUpdates: m.pollUpdates }).map((o) => ({
            name: o.name,
            votes: o.voters.length,
          })),
        }
      : null,
  };
};
