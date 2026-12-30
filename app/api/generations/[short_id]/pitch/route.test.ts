import { describe, it, expect, vi, beforeEach } from "vitest";

// Route-level test for POST /api/generations/<short_id>/pitch. Supabase is mocked.

const updates: Array<Record<string, unknown>> = [];
let row: Record<string, unknown> | null = null;

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseAdmin: () => ({
    from: () => ({
      select: () => ({
        eq: () => ({ is: () => ({ maybeSingle: async () => ({ data: row }) }) }),
      }),
      update: (patch: Record<string, unknown>) => {
        updates.push(patch);
        return { eq: async () => ({ error: null }) };
      },
    }),
  }),
}));

import { POST } from "./route";
import { SHOWCASE_SHORT_IDS } from "@/lib/showcase";

function call(shortId: string, body: unknown) {
  return POST(
    new Request(`https://example.test/api/generations/${shortId}/pitch`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ short_id: shortId }) },
  );
}

beforeEach(() => {
  updates.length = 0;
  row = { id: "gen-1", pitch_section: { title: "t" }, pitch_reviewed: false, deleted_at: null };
});

describe("POST /api/generations/<short_id>/pitch", () => {
  it("lists the three public demo portfolios as showcase", () => {
    expect([...SHOWCASE_SHORT_IDS].sort()).toEqual(
      ["PxFgzb9RUh", "dNfNbTswsb", "ptc4NPeQ6G"].sort(),
    );
  });

  it.each([...SHOWCASE_SHORT_IDS])(
    "refuses to skip the pitch on showcase portfolio %s and writes nothing",
    async (shortId) => {
      const res = await call(shortId, { action: "skip" });
      expect(res.status).toBe(403);
      expect(updates).toHaveLength(0);
    },
  );

  it("refuses an approve-with-edits on a showcase portfolio and writes nothing", async () => {
    const res = await call("dNfNbTswsb", {
      action: "approve",
      edits: { problem: "defaced" },
    });
    expect(res.status).toBe(403);
    const json = (await res.json()) as { ok: boolean; error: string };
    expect(json.ok).toBe(false);
    expect(json.error).toMatch(/read-only/i);
    expect(updates).toHaveLength(0);
  });

  it("still lets a visitor skip the pitch on their own portfolio", async () => {
    const res = await call("WUV3CSNGcn", { action: "skip" });
    expect(res.status).toBe(200);
    expect(updates).toEqual([{ pitch_section: null, pitch_reviewed: true }]);
  });

  it("still lets a visitor approve the pitch on their own portfolio", async () => {
    const res = await call("WUV3CSNGcn", { action: "approve" });
    expect(res.status).toBe(200);
    expect(updates).toEqual([{ pitch_section: { title: "t" }, pitch_reviewed: true }]);
  });
});
