import { describe, it, expect, vi, beforeEach } from "vitest";

// Route-level test for the daily limits on POST /api/research. Supabase and the
// VPS client are mocked, so nothing here runs an agent.

const counts: Record<string, number> = {};
const callVpsAgent = vi.fn(async () => ({
  result: { company_name: "Example" },
  usage: {},
  durationMs: 1,
  webSearchQueries: [],
}));

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseAdmin: () => ({
    rpc: async (_fn: string, args: { p_key: string }) => {
      counts[args.p_key] = (counts[args.p_key] ?? 0) + 1;
      return { data: counts[args.p_key], error: null };
    },
  }),
}));

vi.mock("@/lib/vps/client", () => ({
  callVpsAgent: (...args: unknown[]) => callVpsAgent(...(args as [])),
  VpsClientError: class VpsClientError extends Error {
    status?: number;
  },
}));

import { POST } from "./route";
import {
  dailyBucketKey,
  globalDailyBucketKey,
  GEN_DAILY_LIMIT,
  GEN_GLOBAL_DAILY_LIMIT,
} from "@/lib/rate-limit";

const validBody = {
  jd_paste_text: "Senior Product Manager. You will own onboarding and activation.",
};

function request(ip: string, body: unknown = validBody): Request {
  return new Request("https://example.test/api/research", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": ip },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  for (const k of Object.keys(counts)) delete counts[k];
  callVpsAgent.mockClear();
});

describe("POST /api/research daily limits", () => {
  it("accepts a request under both limits and runs the agent once", async () => {
    const res = await POST(request("203.0.113.7"));
    expect(res.status).toBe(200);
    expect(callVpsAgent).toHaveBeenCalledTimes(1);
  });

  it("counts against the same per-IP bucket as /api/generate", async () => {
    counts[dailyBucketKey("gen", "203.0.113.7", new Date())] = GEN_DAILY_LIMIT;
    const res = await POST(request("203.0.113.7"));
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toMatch(/^\d+$/);
    expect(callVpsAgent).not.toHaveBeenCalled();
  });

  it("returns 429 for a fresh IP once the global daily budget is used up", async () => {
    counts[globalDailyBucketKey(new Date())] = GEN_GLOBAL_DAILY_LIMIT;
    const res = await POST(request("198.51.100.9"));
    expect(res.status).toBe(429);
    expect(callVpsAgent).not.toHaveBeenCalled();
  });

  it("rejects an invalid body with 400 before touching either counter", async () => {
    const res = await POST(request("203.0.113.7", {}));
    expect(res.status).toBe(400);
    expect(Object.keys(counts)).toHaveLength(0);
  });
});
