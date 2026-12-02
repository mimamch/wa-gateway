import { env } from "./env.ts";

type Release = { version: string; url: string; publishedAt: string };

// ponytail: cached per process, refreshed lazily on the next request after it goes stale
const FRESH_MS = 12 * 3600_000;
const RETRY_MS = 3600_000; // after a failed check (offline, GitHub rate limit)
let cache: { release: Release | null; until: number } | null = null;

/** Newest stable GitHub release; every release also publishes the X.Y.Z / latest image. null = unknown. */
export const latestRelease = async (): Promise<Release | null> => {
  if (!env.UPDATE_CHECK) return null;
  if (cache && cache.until > Date.now()) return cache.release;
  try {
    const res = await fetch("https://api.github.com/repos/mimamch/wa-gateway/releases/latest", {
      headers: { accept: "application/vnd.github+json", "user-agent": "wa-gateway" },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
    const r = (await res.json()) as { tag_name: string; html_url: string; published_at: string };
    const release = { version: r.tag_name.replace(/^v/, ""), url: r.html_url, publishedAt: r.published_at };
    cache = { release, until: Date.now() + FRESH_MS };
  } catch (error) {
    console.warn("[update] check failed:", error instanceof Error ? error.message : error);
    cache = { release: cache?.release ?? null, until: Date.now() + RETRY_MS };
  }
  return cache.release;
};
