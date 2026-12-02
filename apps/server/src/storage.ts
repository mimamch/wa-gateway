// Media files: local disk by default, any S3-compatible bucket (AWS, R2, MinIO, …) when S3_BUCKET is set.
import fs from "node:fs/promises";
import path from "node:path";
import { AwsClient } from "aws4fetch";
import { env } from "./env.ts";

const s3 = env.S3_BUCKET
  ? new AwsClient({
      accessKeyId: env.S3_ACCESS_KEY_ID!,
      secretAccessKey: env.S3_SECRET_ACCESS_KEY!,
      region: env.S3_REGION,
      service: "s3",
    })
  : null;

// path-style (endpoint/bucket/key): works on AWS, R2, MinIO and friends without DNS setup
const objectUrl = (key: string) =>
  `${(env.S3_ENDPOINT ?? `https://s3.${env.S3_REGION}.amazonaws.com`).replace(/\/+$/, "")}/${env.S3_BUCKET}/${key}`;

// Keys are "media/<file>" (webhooks, served publicly) or "inbox-media/<session>/<id>" (dashboard only).
// Callers only pass [\w.-] segments, so keys never escape these folders.
const localPath = (key: string) =>
  key.startsWith("media/") ? path.join(env.MEDIA_DIR, key.slice("media/".length)) : path.join(env.DATA_DIR, key);

export const saveFile = async (key: string, data: Uint8Array) => {
  if (s3) {
    const res = await s3.fetch(objectUrl(key), { method: "PUT", body: new Uint8Array(data) });
    if (!res.ok) throw new Error(`S3 upload of ${key} failed: ${res.status} ${await res.text()}`);
    return;
  }
  const file = localPath(key);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, data);
};

/** null when the file doesn't exist. With S3 on, falls back to disk for files saved before switching. */
export const readFile = async (key: string): Promise<Buffer | null> => {
  if (s3) {
    const res = await s3.fetch(objectUrl(key));
    if (res.ok) return Buffer.from(await res.arrayBuffer());
    if (res.status !== 404) throw new Error(`S3 download of ${key} failed: ${res.status} ${await res.text()}`);
  }
  return fs.readFile(localPath(key)).catch(() => null);
};

export const usesS3 = Boolean(s3);
