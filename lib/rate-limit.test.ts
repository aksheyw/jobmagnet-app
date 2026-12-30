import { describe, it, expect, vi } from "vitest";
import {
  getClientIp,
  dailyBucketKey,
  checkRateLimit,
  secondsUntilNextUtcDay,
  GEN_DAILY_LIMIT,
  GEN_GLOBAL_DAILY_LIMIT,
  globalDailyBucketKey,
  checkDailyLimits,
} from "./rate-limit";

describe("getClientIp", () => {
  it("uses the first entry of x-forwarded-for (the Vercel-set client IP)", () => {
    const h = new Headers({ "x-forwarded-for": "203.0.113.7, 70.41.3.18" });
    expect(getClientIp(h)).toBe("203.0.113.7");
  });

  it("trims surrounding whitespace", () => {
    const h = new Headers({ "x-forwarded-for": "  203.0.113.7  " });
    expect(getClientIp(h)).toBe("203.0.113.7");
  });

  it("falls back to x-real-ip when x-forwarded-for is absent", () => {
    const h = new Headers({ "x-real-ip": "198.51.100.9" });
    expect(getClientIp(h)).toBe("198.51.100.9");
  });

  it("returns 'unknown' when no IP headers are present", () => {
    expect(getClientIp(new Headers())).toBe("unknown");
  });
});

describe("dailyBucketKey", () => {
  it("builds a `prefix:ip:UTC-date` key", () => {
    const d = new Date("2026-05-29T13:45:00Z");
    expect(dailyBucketKey("gen", "203.0.113.7", d)).toBe(
      "gen:203.0.113.7:2026-05-29",
    );
  });

  it("rolls to a new bucket at UTC midnight (auto-reset)", () => {
    const before = new Date("2026-05-29T23:59:59Z");
    const after = new Date("2026-05-30T00:00:01Z");
    expect(dailyBucketKey("gen", "x", before)).not.toBe(
      dailyBucketKey("gen", "x", after),
    );
  });
});

describe("secondsUntilNextUtcDay", () => {
  it("counts down to the next UTC midnight", () => {
    expect(secondsUntilNextUtcDay(new Date("2026-05-29T23:59:59Z"))).toBe(1);
    expect(secondsUntilNextUtcDay(new Date("2026-05-29T00:00:00Z"))).toBe(86400);
  });

  it("never returns less than 1", () => {
    expect(
      secondsUntilNextUtcDay(new Date("2026-05-29T23:59:59.999Z")),
    ).toBeGreaterThanOrEqual(1);
  });
});

describe("checkRateLimit", () => {
  it("allows when the new count is under the limit", async () => {
    const r = await checkRateLimit(async () => 1, "k", 10);
    expect(r.allowed).toBe(true);
    expect(r.count).toBe(1);
  });

  it("allows on the exact limit boundary (count <= limit)", async () => {
    const r = await checkRateLimit(async () => 10, "k", 10);
    expect(r.allowed).toBe(true);
  });

  it("blocks when the new count exceeds the limit", async () => {
    const r = await checkRateLimit(async () => 11, "k", 10);
    expect(r.allowed).toBe(false);
    expect(r.count).toBe(11);
  });

  it("passes the exact key to the increment fn", async () => {
    const inc = vi.fn(async () => 1);
    await checkRateLimit(inc, "gen:1.2.3.4:2026-05-29", 10);
    expect(inc).toHaveBeenCalledWith("gen:1.2.3.4:2026-05-29");
  });

  it("fails OPEN when the store throws (never block legit users on infra error)", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await checkRateLimit(
      async () => {
        throw new Error("db down");
      },
      "k",
      10,
    );
    expect(r.allowed).toBe(true);
    expect(r.count).toBe(0);
    spy.mockRestore();
  });

  it("fails OPEN when increment returns a non-finite count (don't silently block)", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await checkRateLimit(async () => Number.NaN, "k", 10);
    expect(r.allowed).toBe(true);
    expect(r.count).toBe(0);
    spy.mockRestore();
  });
});

describe("GEN_DAILY_LIMIT", () => {
  it("is a generous default (>= 10) so judges aren't blocked", () => {
    expect(GEN_DAILY_LIMIT).toBeGreaterThanOrEqual(10);
  });
});

describe("globalDailyBucketKey", () => {
  it("is one shared key per UTC day, with no IP in it", () => {
    const now = new Date("2026-12-30T23:59:59Z");
    expect(globalDailyBucketKey(now)).toBe("runs:global:2026-12-30");
  });

  it("rolls over at UTC midnight", () => {
    expect(globalDailyBucketKey(new Date("2026-12-31T00:00:00Z"))).toBe(
      "runs:global:2026-12-31",
    );
  });
});

describe("GEN_GLOBAL_DAILY_LIMIT", () => {
  it("is above the per-IP limit, so one visitor cannot use up the whole day", () => {
    expect(GEN_GLOBAL_DAILY_LIMIT).toBeGreaterThan(GEN_DAILY_LIMIT);
  });
});

describe("checkDailyLimits", () => {
  const now = new Date("2026-12-30T10:00:00Z");
  const counter = (start: Record<string, number>) => {
    const counts: Record<string, number> = { ...start };
    const calls: string[] = [];
    const increment = async (key: string) => {
      calls.push(key);
      counts[key] = (counts[key] ?? 0) + 1;
      return counts[key];
    };
    return { increment, calls };
  };

  it("allows a request under both limits and counts it in both buckets", async () => {
    const { increment, calls } = counter({});
    const r = await checkDailyLimits(increment, "203.0.113.7", now, {
      perIp: 10,
      global: 25,
    });
    expect(r).toEqual({ allowed: true, blockedBy: null });
    expect(calls).toEqual(["gen:203.0.113.7:2026-12-30", "runs:global:2026-12-30"]);
  });

  it("blocks on the per-IP limit first and does NOT spend a global slot", async () => {
    const { increment, calls } = counter({ "gen:203.0.113.7:2026-12-30": 10 });
    const r = await checkDailyLimits(increment, "203.0.113.7", now, {
      perIp: 10,
      global: 25,
    });
    expect(r).toEqual({ allowed: false, blockedBy: "ip" });
    expect(calls).toEqual(["gen:203.0.113.7:2026-12-30"]);
  });

  it("blocks a fresh IP once the global daily budget is used up", async () => {
    const { increment } = counter({ "runs:global:2026-12-30": 25 });
    const r = await checkDailyLimits(increment, "198.51.100.9", now, {
      perIp: 10,
      global: 25,
    });
    expect(r).toEqual({ allowed: false, blockedBy: "global" });
  });

  it("uses one per-IP bucket for every route, so the cap is per visitor", async () => {
    const { increment, calls } = counter({});
    await checkDailyLimits(increment, "203.0.113.7", now, { perIp: 10, global: 25 });
    await checkDailyLimits(increment, "203.0.113.7", now, { perIp: 10, global: 25 });
    expect(calls.filter((k) => k.startsWith("gen:"))).toEqual([
      "gen:203.0.113.7:2026-12-30",
      "gen:203.0.113.7:2026-12-30",
    ]);
  });

  it("skips both limits for an unknown IP (local dev, not the public surface)", async () => {
    const { increment, calls } = counter({});
    const r = await checkDailyLimits(increment, "unknown", now, {
      perIp: 10,
      global: 25,
    });
    expect(r).toEqual({ allowed: true, blockedBy: null });
    expect(calls).toEqual([]);
  });

  it("fails OPEN when the counter store is down", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await checkDailyLimits(
      async () => {
        throw new Error("db down");
      },
      "203.0.113.7",
      now,
      { perIp: 10, global: 25 },
    );
    expect(r).toEqual({ allowed: true, blockedBy: null });
    spy.mockRestore();
  });
});
