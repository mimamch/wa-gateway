import { getContentType, normalizeMessageContent, type proto } from "baileys";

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
