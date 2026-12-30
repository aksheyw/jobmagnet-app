import { describe, it, expect, vi, beforeEach } from "vitest";

// Route-level test for the daily limits on POST /api/generate. Supabase and the
// VPS bridge are mocked, so nothing here creates a job or runs an agent.

const counts: Record<string, number> = {};
const inserted: unknown[] = [];
const startOrchestration = vi.fn(async () => undefined);

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseAdmin: () => ({
    rpc: async (_fn: string, args: { p_key: string }) => {
      counts[args.p_key] = (counts[args.p_key] ?? 0) + 1;
      return { data: counts[args.p_key], error: null };
    },
    from: () => ({
      insert: (row: unknown) => {
        inserted.push(row);
        return {
          select: () => ({
            single: async () => ({ data: { id: "job-1" }, error: null }),
          }),
        };
      },
    }),
  }),
}));

vi.mock("@/lib/vps/orchestrate", () => ({
  startOrchestration: (...args: unknown[]) => startOrchestration(...(args as [])),
  OrchestrateError: class OrchestrateError extends Error {},
}));

import { POST } from "./route";
import {
  dailyBucketKey,
  globalDailyBucketKey,
  GEN_DAILY_LIMIT,
  GEN_GLOBAL_DAILY_LIMIT,
} from "@/lib/rate-limit";

const validBody = {
  jd_paste_text: "Senior Product Manager. You will own onboarding and activation for the product.",
  parsed_profile: { raw_text: "A fictional profile used only in this test." },
};

function request(ip: string, body: unknown = validBody): Request {
  return new Request("https://example.test/api/generate", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": ip },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  for (const k of Object.keys(counts)) delete counts[k];
  inserted.length = 0;
  startOrchestration.mockClear();
});

describe("POST /api/generate daily limits", () => {
  it("accepts a request under both limits and starts one run", async () => {
    const res = await POST(request("203.0.113.7"));
    expect(res.status).toBe(200);
    expect(inserted).toHaveLength(1);
    expect(startOrchestration).toHaveBeenCalledTimes(1);
  });

  it("returns 429 for an IP over its own cap, without creating a job", async () => {
    const now = new Date();
    counts[dailyBucketKey("gen", "203.0.113.7", now)] = GEN_DAILY_LIMIT;
    const res = await POST(request("203.0.113.7"));
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toMatch(/^\d+$/);
    expect(inserted).toHaveLength(0);
    expect(startOrchestration).not.toHaveBeenCalled();
    // The blocked visitor must not spend a slot from the shared budget.
    expect(counts[globalDailyBucketKey(now)]).toBeUndefined();
  });

  it("returns 429 for a fresh IP once the global daily budget is used up", async () => {
    counts[globalDailyBucketKey(new Date())] = GEN_GLOBAL_DAILY_LIMIT;
    const res = await POST(request("198.51.100.9"));
    expect(res.status).toBe(429);
    const json = (await res.json()) as { ok: boolean; error: string };
    expect(json.ok).toBe(false);
    expect(json.error).toMatch(/all used up/);
    expect(inserted).toHaveLength(0);
    expect(startOrchestration).not.toHaveBeenCalled();
  });

  it("rejects an invalid body with 400 before touching either counter", async () => {
    const res = await POST(request("203.0.113.7", { parsed_profile: {} }));
    expect(res.status).toBe(400);
    expect(Object.keys(counts)).toHaveLength(0);
  });
});
