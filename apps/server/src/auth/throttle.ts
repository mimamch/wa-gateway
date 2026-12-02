// ponytail: in-memory per process, keyed by email (an IP from x-forwarded-for can be spoofed). Someone who knows
// an email can lock that account out for up to 15 minutes; move to per-IP behind a trusted proxy if that bites.
const MAX_FAILURES = 10;
const WINDOW_MS = 15 * 60_000;
const failures = new Map<string, { count: number; until: number }>();

/** Ms until `key` may try again; 0 = go ahead. */
export const lockedFor = (key: string, now = Date.now()) => {
  const f = failures.get(key);
  return f && f.until > now && f.count >= MAX_FAILURES ? f.until - now : 0;
};

export const recordFailure = (key: string, now = Date.now()) => {
  const f = failures.get(key);
  if (f && f.until > now) return void f.count++;
  if (failures.size > 10_000) for (const [k, v] of failures) if (v.until <= now) failures.delete(k);
  failures.set(key, { count: 1, until: now + WINDOW_MS });
};

export const clearFailures = (key: string) => failures.delete(key);
