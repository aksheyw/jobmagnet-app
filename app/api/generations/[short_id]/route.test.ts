import { describe, it, expect, vi } from "vitest";

// Route-level test for GET /api/generations/<short_id>. Supabase is mocked.

const stored = "https://engine.example.test/download/job-1?exp=1&sig=storedsignature";
let genRow: Record<string, unknown> | null = null;

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseAdmin: () => ({
    from: (table: string) => {
      if (table === "generations") {
        return {
          select: () => ({
            eq: () => ({ is: () => ({ maybeSingle: async () => ({ data: genRow, error: null }) }) }),
          }),
        };
      }
      if (table === "codex_usage") {
        return { select: () => ({ eq: () => ({ order: async () => ({ data: [] }) }) }) };
      }
      return {
        select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { pitch_stance: null } }) }) }),
      };
    },
  }),
}));

import { GET } from "./route";

function call(shortId: string) {
  return GET(new Request(`https://example.test/api/generations/${shortId}`), {
    params: Promise.resolve({ short_id: shortId }),
  });
}

describe("GET /api/generations/<short_id>", () => {
  it("never returns the stored signed link; it points at our own download route", async () => {
    genRow = { id: "g", short_id: "abcd1234", job_id: "job-1", zip_url: stored };
    const res = await call("abcd1234");
    const text = await res.text();
    expect(res.status).toBe(200);
    expect(text).not.toContain("storedsignature");
    expect(JSON.parse(text).generation.zip_url).toBe("/api/generations/abcd1234/download");
  });

  it("returns zip_url null when the portfolio has no zip", async () => {
    genRow = { id: "g", short_id: "abcd1234", job_id: "job-1", zip_url: null };
    const json = (await (await call("abcd1234")).json()) as { generation: { zip_url: null } };
    expect(json.generation.zip_url).toBeNull();
  });

  it("returns 404 for an unknown portfolio", async () => {
    genRow = null;
    expect((await call("nope1234")).status).toBe(404);
  });
});
