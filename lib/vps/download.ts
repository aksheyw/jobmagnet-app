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
    if (!parsed.success) {
      throw new DownloadLinkError("engine returned an unexpected response");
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

/**
 * True when a fresh link is safe to redirect a visitor to: same origin as the
 * link stored for this portfolio at generation time, and the download path of
 * this exact job. Guards against redirecting anywhere else if the engine's
 * answer is ever wrong.
 */
export function isExpectedDownloadUrl(
  freshUrl: string,
  storedUrl: string,
  jobId: string,
): boolean {
  try {
    const fresh = new URL(freshUrl);
    const stored = new URL(storedUrl);
    return (
      fresh.protocol === "https:" &&
      fresh.username === "" &&
      fresh.password === "" &&
      fresh.origin === stored.origin &&
      fresh.pathname === `/download/${encodeURIComponent(jobId)}`
    );
  } catch {
    return false;
  }
}
