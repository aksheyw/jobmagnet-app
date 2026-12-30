import { NextResponse } from "next/server";
import { createSupabaseAdmin } from "@/lib/supabase/server";
import { DownloadLinkError, requestFreshDownloadUrl } from "@/lib/vps/download";

export const runtime = "nodejs";

const SHORT_ID_REGEX = /^[a-zA-Z0-9_-]{4,32}$/;

function fail(status: number, error: string) {
  return NextResponse.json({ ok: false, error }, { status });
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
  _req: Request,
  { params }: { params: Promise<{ short_id: string }> },
) {
  const { short_id } = await params;
  if (!SHORT_ID_REGEX.test(short_id)) return fail(400, "invalid short_id");

  const supabase = createSupabaseAdmin();
  const { data: gen, error } = await supabase
    .from("generations")
    .select("id, job_id, pitch_section, pitch_reviewed, zip_url")
    .eq("short_id", short_id)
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

  try {
    const url = await requestFreshDownloadUrl(gen.job_id as string);
    const res = NextResponse.redirect(url, 302);
    res.headers.set("Cache-Control", "private, no-store");
    return res;
  } catch (err) {
    if (err instanceof DownloadLinkError && err.status === 404) {
      return fail(404, "the download file is no longer available");
    }
    console.error("download: could not get a fresh link", {
      short_id,
      err: err instanceof Error ? err.message : err,
    });
    return fail(502, "download is temporarily unavailable");
  }
}
