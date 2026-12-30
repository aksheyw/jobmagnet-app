import { describe, it, expect, vi, beforeEach } from "vitest";

// Route-level test for GET /api/generations/<short_id>/download. Supabase and the
// engine call are mocked.

let row: Record<string, unknown> | null = null;
const requestFreshDownloadUrl = vi.fn(
  async (jobId: string) => `https://engine.example.test/download/${jobId}?exp=1&sig=abc`,
);

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseAdmin: () => ({
    from: () => ({
      select: () => ({
        eq: () => ({ is: () => ({ maybeSingle: async () => ({ data: row, error: null }) }) }),
      }),
    }),
  }),
}));

vi.mock("@/lib/vps/download", () => {
  class DownloadLinkError extends Error {
    constructor(message: string, public readonly status?: number) {
      super(message);
    }
  }
  return {
    DownloadLinkError,
    requestFreshDownloadUrl: (jobId: string) => requestFreshDownloadUrl(jobId),
  };
});

import { GET } from "./route";
import { DownloadLinkError } from "@/lib/vps/download";

function call(shortId: string) {
  return GET(new Request(`https://example.test/api/generations/${shortId}/download`), {
    params: Promise.resolve({ short_id: shortId }),
  });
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

  it("returns 502 when the engine is unreachable", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    requestFreshDownloadUrl.mockRejectedValueOnce(new DownloadLinkError("down"));
    expect((await call("abcd1234")).status).toBe(502);
    spy.mockRestore();
  });
});
