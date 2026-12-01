import fs from "node:fs/promises";
import path from "node:path";
import { downloadMediaMessage, type WAMessage } from "baileys";
import { env } from "../env.ts";

const kinds = {
  image: (m: WAMessage) => m.message?.imageMessage && "jpg",
  video: (m: WAMessage) => m.message?.videoMessage && "mp4",
  audio: (m: WAMessage) => m.message?.audioMessage && "mp3",
  document: (m: WAMessage) =>
    m.message?.documentMessage && (m.message.documentMessage.fileName?.split(".").pop() || "bin"),
};

export type MediaFiles = Record<keyof typeof kinds, string | null>;

/** Downloads attached media into MEDIA_DIR; returns file names (served at /media/<name>). */
export const saveIncomingMedia = async (message: WAMessage): Promise<MediaFiles> => {
  const result: MediaFiles = { image: null, video: null, document: null, audio: null };
  for (const [kind, ext] of Object.entries(kinds) as [keyof MediaFiles, (m: WAMessage) => unknown][]) {
    const extension = ext(message);
    if (typeof extension !== "string") continue;
    const fileName = `${message.key.id}.${extension}`;
    await fs.mkdir(env.MEDIA_DIR, { recursive: true });
    await fs.writeFile(path.join(env.MEDIA_DIR, fileName), await downloadMediaMessage(message, "buffer", {}));
    result[kind] = fileName;
  }
  return result;
};
