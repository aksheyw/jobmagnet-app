import { NextResponse } from "next/server";
import { createSupabaseAdmin } from "@/lib/supabase/server";
import {
  DownloadLinkError,
  isExpectedDownloadUrl,
  requestFreshDownloadUrl,
} from "@/lib/vps/download";
import {
  checkRateLimit,
  dailyBucketKey,
  getClientIp,
  secondsUntilNextUtcDay,
  DOWNLOAD_DAILY_LIMIT,
  RATE_LIMIT_TTL_SECONDS,
} from "@/lib/rate-limit";

export const runtime = "nodejs";

const SHORT_ID_REGEX = /^[a-zA-Z0-9_-]{4,32}$/;

function fail(status: number, error: string) {
  return NextResponse.json({ ok: false, error }, { status });
}

/**
 * Per-visitor daily cap. The demo links are public, so without it one visitor
 * could hammer the engine through this route. Skipped for an unknown IP (local
 * dev) and fails open, the same as the generation caps.
 */
async function underDownloadCap(
  supabase: ReturnType<typeof createSupabaseAdmin>,
  ip: string,
  now: Date,
): Promise<boolean> {
  if (ip === "unknown") return true;
  const limit = await checkRateLimit(
    async (key) => {
      const { data, error } = await supabase.rpc("increment_rate_limit", {
        p_key: key,
        p_ttl_seconds: RATE_LIMIT_TTL_SECONDS,
      });
      if (error) throw error;
      return Number(data);
    },
    dailyBucketKey("dl", ip, now),
    DOWNLOAD_DAILY_LIMIT,
  );
  return limit.allowed;
}

/**
 * Read the portfolio and apply the access rules. Returns what the redirect
 * needs, or the error response to send.
 */
async function loadDownloadable(
  supabase: ReturnType<typeof createSupabaseAdmin>,
  shortId: string,
): Promise<{ jobId: string; storedUrl: string } | NextResponse> {
  const { data: gen, error } = await supabase
    .from("generations")
    .select("id, job_id, pitch_section, pitch_reviewed, zip_url")
    .eq("short_id", shortId)
    .is("deleted_at", null)
    .maybeSingle();

  if (error) {
    console.error("download: generations read failed", error);
    return fail(500, "failed to read generation");
  }
  if (!gen) return fail(404, "generation not found");
  if (!gen.job_id || !gen.zip_url) return fail(404, "no download for this portfolio");
  if (gen.pitch_section != null && !gen.pitch_reviewed) {
    return fail(403, "review the pitch before downloading");
  }
  return { jobId: gen.job_id as string, storedUrl: gen.zip_url as string };
}

/**
 * GET /api/generations/<short_id>/download — redirect to a fresh download link.
 *
 * The link stored in `zip_url` was signed once and expires after 7 days. This
 * route asks the engine for a new short-lived link on every click, so Download
 * keeps working for as long as the zip exists. Same access rule as reading the
 * portfolio: anyone who has the short_id. The pitch gate is enforced here too,
 * not only in the editor UI.
 */
export async function GET(
  req: Request,
  { params }: { params: Promise<{ short_id: string }> },
) {
  const { short_id } = await params;
  if (!SHORT_ID_REGEX.test(short_id)) return fail(400, "invalid short_id");

  const supabase = createSupabaseAdmin();
  const found = await loadDownloadable(supabase, short_id);
  if (found instanceof NextResponse) return found;
  const { jobId, storedUrl } = found;

  const now = new Date();
  if (!(await underDownloadCap(supabase, getClientIp(req.headers), now))) {
    return NextResponse.json(
      { ok: false, error: "too many downloads today, try again tomorrow" },
      { status: 429, headers: { "Retry-After": String(secondsUntilNextUtcDay(now)) } },
    );
  }

  try {
    const url = await requestFreshDownloadUrl(jobId);
    if (!isExpectedDownloadUrl(url, storedUrl, jobId)) {
      throw new DownloadLinkError("engine returned an unexpected download link");
    }
    const res = NextResponse.redirect(url, 302);
    res.headers.set("Cache-Control", "private, no-store");
    return res;
  } catch (err) {
    if (err instanceof DownloadLinkError && err.status === 404) {
      // Also what an engine without /sign-download, or a wrong engine URL, returns.
      console.error("download: engine has no zip for this job", { short_id, jobId });
      return fail(404, "the download file is no longer available");
    }
    console.error("download: could not get a fresh link", {
      short_id,
      err: err instanceof Error ? err.message : err,
    });
    return fail(502, "download is temporarily unavailable");
  }
}
