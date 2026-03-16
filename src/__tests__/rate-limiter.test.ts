import { describe, it, expect, afterEach } from "vitest";
import { RateLimiter } from "../security/rate-limiter.js";

describe("RateLimiter", () => {
  let limiter: RateLimiter;

  afterEach(() => {
    limiter?.destroy();
  });

  it("allows requests under the limit", () => {
    limiter = new RateLimiter({ maxRequests: 5 });
    for (let i = 0; i < 5; i++) {
      expect(limiter.check("192.168.1.1")).toBe(true);
    }
  });

  it("blocks requests over the limit", () => {
    limiter = new RateLimiter({ maxRequests: 3 });
    expect(limiter.check("10.0.0.1")).toBe(true);
    expect(limiter.check("10.0.0.1")).toBe(true);
    expect(limiter.check("10.0.0.1")).toBe(true);
    expect(limiter.check("10.0.0.1")).toBe(false);
  });

  it("tracks IPs independently", () => {
    limiter = new RateLimiter({ maxRequests: 2 });
    expect(limiter.check("10.0.0.1")).toBe(true);
    expect(limiter.check("10.0.0.1")).toBe(true);
    expect(limiter.check("10.0.0.1")).toBe(false);
    expect(limiter.check("10.0.0.2")).toBe(true);
  });

  it("reports remaining requests", () => {
    limiter = new RateLimiter({ maxRequests: 5 });
    expect(limiter.remaining("10.0.0.1")).toBe(5);
    limiter.check("10.0.0.1");
    expect(limiter.remaining("10.0.0.1")).toBe(4);
  });
});
