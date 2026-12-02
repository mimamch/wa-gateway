import { downloadMediaMessage, type WAMessage } from "baileys";
import { saveFile } from "../storage.ts";

const kinds = {
  image: (m: WAMessage) => m.message?.imageMessage && "jpg",
  video: (m: WAMessage) => m.message?.videoMessage && "mp4",
  audio: (m: WAMessage) => m.message?.audioMessage && "mp3",
  document: (m: WAMessage) =>
    m.message?.documentMessage && (m.message.documentMessage.fileName?.split(".").pop()?.replace(/\W/g, "") || "bin"),
};

export type MediaFiles = Record<keyof typeof kinds, string | null>;

/** Saves attached media to MEDIA_DIR (or S3); returns file names (served at /media/<name>). */
export const saveIncomingMedia = async (message: WAMessage): Promise<MediaFiles> => {
  const result: MediaFiles = { image: null, video: null, document: null, audio: null };
  for (const [kind, ext] of Object.entries(kinds) as [keyof MediaFiles, (m: WAMessage) => unknown][]) {
    const extension = ext(message);
    if (typeof extension !== "string") continue;
    const fileName = `${message.key.id}.${extension}`;
    await saveFile(`media/${fileName}`, await downloadMediaMessage(message, "buffer", {}));
    result[kind] = fileName;
  }
  return result;
};
