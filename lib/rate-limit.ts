/**
 * Per-IP fixed-window rate limiting for the public generation endpoint (F92).
 *
 * Goal: stop a single visitor from draining the shared ChatGPT Plus quota via the
 * public /api/generate link, WITHOUT blocking judges who try a handful of times.
 * The policy lives here (unit-tested); the database is used only as an atomic counter
 * (see increment_rate_limit() in migration 0002).
 */

// Generous daily cap per IP. Override with RATE_LIMIT_GEN_PER_DAY to relax for a demo.
// The global budget below still applies, so raise RATE_LIMIT_GEN_GLOBAL_PER_DAY too.
// A value of 0 (or anything not a number) falls back to the default; it is not an off switch.
export const GEN_DAILY_LIMIT = Number(process.env.RATE_LIMIT_GEN_PER_DAY) || 10;

// Global daily budget: total agent runs per UTC day across ALL visitors. The per-IP
// cap alone does not protect the shared quota from someone rotating IP addresses.
// Override with RATE_LIMIT_GEN_GLOBAL_PER_DAY.
// ponytail: one fixed number for every route. Raise it, or split it per route, if
// real visitors start hitting "today's free generations are used up".
export const GEN_GLOBAL_DAILY_LIMIT =
  Number(process.env.RATE_LIMIT_GEN_GLOBAL_PER_DAY) || 25;

// Downloads per visitor per UTC day. A download costs no model run, so this is far
// looser than the generation caps. It stops one visitor hammering the engine.
// Override with RATE_LIMIT_DOWNLOAD_PER_DAY.
export const DOWNLOAD_DAILY_LIMIT =
  Number(process.env.RATE_LIMIT_DOWNLOAD_PER_DAY) || 60;

// TTL on a daily counter row: comfortably covers the 24h window plus a cleanup grace.
export const RATE_LIMIT_TTL_SECONDS = 60 * 60 * 48;

/**
 * Resolve the client IP. On Vercel, `x-forwarded-for` is set by the platform and
 * external IPs are NOT forwarded (spoof-safe unless an Enterprise trusted proxy is
 * enabled), so its first entry is the real client. `x-real-ip` is a fallback. Local
 * dev (no proxy headers) collapses to "unknown" — acceptable; not the threat surface.
 */
export function getClientIp(headers: Headers): string {
  const xff = headers.get("x-forwarded-for");
  if (xff) {
    const first = xff.split(",")[0]?.trim();
    if (first) return first;
  }
  const real = headers.get("x-real-ip")?.trim();
  return real || "unknown";
}

/** Fixed-window bucket key: `<prefix>:<ip>:<UTC date>`. A new key each UTC day = auto-reset. */
export function dailyBucketKey(prefix: string, ip: string, now: Date): string {
  const day = now.toISOString().slice(0, 10);
  return `${prefix}:${ip}:${day}`;
}

// Every public route that starts an agent run counts against ONE per-IP bucket.
// With a bucket per route, one visitor could use the cap once per route and take
// most of the global budget alone.
const RUN_BUCKET_PREFIX = "gen";

/** Shared bucket key for the global daily budget: `runs:global:<UTC date>`. No IP in it. */
export function globalDailyBucketKey(now: Date): string {
  return `runs:global:${now.toISOString().slice(0, 10)}`;
}

/** Seconds until the daily bucket resets (next UTC midnight). Used for the Retry-After header. */
export function secondsUntilNextUtcDay(now: Date): number {
  const next = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate() + 1,
  );
  return Math.max(1, Math.ceil((next - now.getTime()) / 1000));
}

export interface RateLimitResult {
  allowed: boolean;
  count: number;
  limit: number;
}

/**
 * Increment the counter for `key` and decide whether the request is allowed.
 * `increment` must atomically add 1 and return the NEW count (the Postgres upsert RPC).
 * Fails OPEN: a rate limiter must never take the service down when its store is down.
 */
export async function checkRateLimit(
  increment: (key: string) => Promise<number>,
  key: string,
  limit: number,
): Promise<RateLimitResult> {
  try {
    const count = await increment(key);
    // A non-finite count means "the store returned something we can't trust"
    // (e.g. an unexpected RPC shape) — treat it like a store error and fail open
    // rather than letting `NaN <= limit` (always false) silently block the request.
    if (!Number.isFinite(count)) {
      console.error("[rate-limit] non-numeric count, failing open", count);
      return { allowed: true, count: 0, limit };
    }
    return { allowed: count <= limit, count, limit };
  } catch (err) {
    console.error("[rate-limit] store error, failing open", err);
    return { allowed: true, count: 0, limit };
  }
}

export interface DailyLimitsResult {
  allowed: boolean;
  /** Which limit refused the request, or null when it is allowed. */
  blockedBy: "ip" | "global" | null;
}

/**
 * Apply both daily limits to one request: the per-IP cap, then the global budget.
 *
 * The per-IP check runs first, so a visitor who is already over their own cap does
 * not spend a slot from the shared global budget. The per-IP bucket is shared by
 * every route that calls this, so the cap is per visitor, not per visitor per route. An "unknown" IP means the request
 * did not come through Vercel (local dev), so both limits are skipped; see the
 * routes for why. Each check fails open on its own (see checkRateLimit).
 */
export async function checkDailyLimits(
  increment: (key: string) => Promise<number>,
  ip: string,
  now: Date,
  limits: { perIp: number; global: number } = {
    perIp: GEN_DAILY_LIMIT,
    global: GEN_GLOBAL_DAILY_LIMIT,
  },
): Promise<DailyLimitsResult> {
  if (ip === "unknown") return { allowed: true, blockedBy: null };

  const perIp = await checkRateLimit(
    increment,
    dailyBucketKey(RUN_BUCKET_PREFIX, ip, now),
    limits.perIp,
  );
  if (!perIp.allowed) return { allowed: false, blockedBy: "ip" };

  const global = await checkRateLimit(
    increment,
    globalDailyBucketKey(now),
    limits.global,
  );
  if (!global.allowed) return { allowed: false, blockedBy: "global" };

  return { allowed: true, blockedBy: null };
}
