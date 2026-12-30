import { describe, it, expect } from "vitest";
import { isExpectedDownloadUrl } from "./download";

const stored = "https://engine.example.test/download/job-1?exp=1&sig=old";

describe("isExpectedDownloadUrl", () => {
  it("accepts a fresh link on the same host for the same job", () => {
    expect(isExpectedDownloadUrl("https://engine.example.test/download/job-1?exp=9&sig=new", stored, "job-1")).toBe(true);
  });
  it("rejects another host", () => {
    expect(isExpectedDownloadUrl("https://evil.example.test/download/job-1?exp=9&sig=new", stored, "job-1")).toBe(false);
  });
  it("rejects a host that only starts with the right name", () => {
    expect(isExpectedDownloadUrl("https://engine.example.test.evil.io/download/job-1", stored, "job-1")).toBe(false);
  });
  it("rejects another job", () => {
    expect(isExpectedDownloadUrl("https://engine.example.test/download/job-2?exp=9&sig=new", stored, "job-1")).toBe(false);
  });
  it("rejects another path on the right host", () => {
    expect(isExpectedDownloadUrl("https://engine.example.test/health", stored, "job-1")).toBe(false);
  });
  it("rejects plain http", () => {
    expect(isExpectedDownloadUrl("http://engine.example.test/download/job-1", "http://engine.example.test/download/job-1", "job-1")).toBe(false);
  });
  it("rejects a link that carries a user name or password", () => {
    expect(isExpectedDownloadUrl("https://a:b@engine.example.test/download/job-1", stored, "job-1")).toBe(false);
  });
  it("rejects text that is not a URL", () => {
    expect(isExpectedDownloadUrl("not a url", stored, "job-1")).toBe(false);
  });
});
