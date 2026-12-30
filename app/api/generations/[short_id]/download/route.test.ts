import { describe, it, expect, vi, beforeEach } from "vitest";

// Route-level test for GET /api/generations/<short_id>/download. Supabase and the
// engine call are mocked.

let row: Record<string, unknown> | null = null;
const requestFreshDownloadUrl = vi.fn(
  async (jobId: string) => `https://engine.example.test/download/${jobId}?exp=1&sig=abc`,
);

const counts: Record<string, number> = {};

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseAdmin: () => ({
    rpc: async (_fn: string, args: { p_key: string }) => {
      counts[args.p_key] = (counts[args.p_key] ?? 0) + 1;
      return { data: counts[args.p_key], error: null };
    },
    from: () => ({
      select: () => ({
        eq: () => ({ is: () => ({ maybeSingle: async () => ({ data: row, error: null }) }) }),
      }),
    }),
  }),
}));

vi.mock("@/lib/vps/download", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/vps/download")>();
  return {
    ...actual,
    requestFreshDownloadUrl: (jobId: string) => requestFreshDownloadUrl(jobId),
  };
});

import { GET } from "./route";
import { DownloadLinkError } from "@/lib/vps/download";
import { dailyBucketKey, DOWNLOAD_DAILY_LIMIT } from "@/lib/rate-limit";

function call(shortId: string, ip = "203.0.113.7") {
  return GET(
    new Request(`https://example.test/api/generations/${shortId}/download`, {
      headers: { "x-forwarded-for": ip },
    }),
    { params: Promise.resolve({ short_id: shortId }) },
  );
}

const reviewed = {
  id: "gen-1",
  job_id: "job-1",
  pitch_section: { title: "t" },
  pitch_reviewed: true,
  zip_url: "https://engine.example.test/download/job-1?exp=0&sig=old",
};

beforeEach(() => {
  row = { ...reviewed };
  for (const k of Object.keys(counts)) delete counts[k];
  requestFreshDownloadUrl.mockClear();
});

describe("GET /api/generations/<short_id>/download", () => {
  it("redirects to a FRESH link, not the stored one", async () => {
    const res = await call("dNfNbTswsb");
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe(
      "https://engine.example.test/download/job-1?exp=1&sig=abc",
    );
    expect(res.headers.get("cache-control")).toMatch(/no-store/);
    expect(requestFreshDownloadUrl).toHaveBeenCalledWith("job-1");
  });

  it("allows a portfolio that has no pitch at all", async () => {
    row = { ...reviewed, pitch_section: null, pitch_reviewed: false };
    expect((await call("abcd1234")).status).toBe(302);
  });

  it("refuses with 403 while the pitch still needs review, and asks for no link", async () => {
    row = { ...reviewed, pitch_reviewed: false };
    const res = await call("ptc4NPeQ6G");
    expect(res.status).toBe(403);
    expect(requestFreshDownloadUrl).not.toHaveBeenCalled();
  });

  it("returns 404 for an unknown portfolio", async () => {
    row = null;
    expect((await call("nope1234")).status).toBe(404);
    expect(requestFreshDownloadUrl).not.toHaveBeenCalled();
  });

  it("returns 404 when the portfolio never had a zip", async () => {
    row = { ...reviewed, zip_url: null };
    expect((await call("abcd1234")).status).toBe(404);
    expect(requestFreshDownloadUrl).not.toHaveBeenCalled();
  });

  it("returns 400 for a malformed id", async () => {
    expect((await call("a!")).status).toBe(400);
  });

  it("returns 404 when the engine no longer has the zip file", async () => {
    requestFreshDownloadUrl.mockRejectedValueOnce(new DownloadLinkError("gone", 404));
    expect((await call("abcd1234")).status).toBe(404);
  });

  it("returns 429 for a visitor over the daily download cap, and asks for no link", async () => {
    counts[dailyBucketKey("dl", "203.0.113.7", new Date())] = DOWNLOAD_DAILY_LIMIT;
    const res = await call("dNfNbTswsb");
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toMatch(/^\d+$/);
    expect(requestFreshDownloadUrl).not.toHaveBeenCalled();
    // Another visitor is not affected.
    expect((await call("dNfNbTswsb", "198.51.100.9")).status).toBe(302);
  });

  it("refuses to redirect to a link on another host", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    requestFreshDownloadUrl.mockResolvedValueOnce(
      "https://evil.example.test/download/job-1?exp=1&sig=abc",
    );
    const res = await call("dNfNbTswsb");
    expect(res.status).toBe(502);
    expect(res.headers.get("location")).toBeNull();
    spy.mockRestore();
  });

  it("refuses to redirect to another job's download", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    requestFreshDownloadUrl.mockResolvedValueOnce(
      "https://engine.example.test/download/job-2?exp=1&sig=abc",
    );
    expect((await call("dNfNbTswsb")).status).toBe(502);
    spy.mockRestore();
  });

  it("returns 502 when the engine is unreachable", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    requestFreshDownloadUrl.mockRejectedValueOnce(new DownloadLinkError("down"));
    expect((await call("abcd1234")).status).toBe(502);
    spy.mockRestore();
  });
});
