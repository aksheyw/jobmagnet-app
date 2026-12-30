import { z } from "zod";

const VPS_BASE_URL = (
  process.env.VPS_BASE_URL ?? "https://jobmagnet-codex.aksheywalia.in"
).replace(/\/$/, "");

const ResponseSchema = z.object({ ok: z.literal(true), url: z.string().url() });

export class DownloadLinkError extends Error {
  constructor(
    message: string,
    public readonly status?: number,
  ) {
    super(message);
    this.name = "DownloadLinkError";
  }
}

/**
 * Ask the engine for a fresh, short-lived signed download link for one job.
 *
 * The link stored at generation time expires after 7 days, so the Download
 * button must not use it. Throws DownloadLinkError; `status` is 404 when the
 * engine no longer has the zip.
 */
export async function requestFreshDownloadUrl(jobId: string): Promise<string> {
  const secret = process.env.VPS_SHARED_SECRET;
  if (!secret) {
    throw new DownloadLinkError("VPS_SHARED_SECRET env var is required server-side");
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const res = await fetch(`${VPS_BASE_URL}/sign-download`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${secret}`,
      },
      body: JSON.stringify({ job_id: jobId }),
      signal: controller.signal,
      cache: "no-store",
    });
    if (!res.ok) {
      throw new DownloadLinkError(`engine /sign-download returned ${res.status}`, res.status);
    }
    const parsed = ResponseSchema.safeParse(await res.json());
    // Only ever redirect a visitor to the engine's own download route.
    if (!parsed.success || !parsed.data.url.startsWith(`${VPS_BASE_URL}/download/`)) {
      throw new DownloadLinkError("engine returned an unexpected download link");
    }
    return parsed.data.url;
  } catch (err) {
    if (err instanceof DownloadLinkError) throw err;
    throw new DownloadLinkError(
      err instanceof Error && err.name === "AbortError"
        ? "engine /sign-download timed out"
        : "engine /sign-download unreachable",
    );
  } finally {
    clearTimeout(timer);
  }
}
