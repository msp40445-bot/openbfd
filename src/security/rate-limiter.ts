/**
 * In-memory sliding window rate limiter.
 * No external dependencies. Tracks request counts per IP per time window.
 */

interface RateEntry {
  count: number;
  resetAt: number;
}

export class RateLimiter {
  private readonly windowMs: number;
  private readonly maxRequests: number;
  private readonly entries = new Map<string, RateEntry>();
  private cleanupTimer: ReturnType<typeof setInterval> | undefined;

  constructor(opts: { windowMs?: number; maxRequests: number }) {
    this.windowMs = opts.windowMs ?? 60_000; // 1 minute default
    this.maxRequests = opts.maxRequests;

    // Periodic cleanup of expired entries to prevent memory leaks
    this.cleanupTimer = setInterval(() => this.cleanup(), this.windowMs * 2);
    // Allow Node to exit even if timer is running
    if (this.cleanupTimer.unref) {
      this.cleanupTimer.unref();
    }
  }

  /**
   * Check if a request from the given key (typically an IP) should be allowed.
   * Returns true if allowed, false if rate limited.
   */
  check(key: string): boolean {
    const now = Date.now();
    const entry = this.entries.get(key);

    if (!entry || now >= entry.resetAt) {
      this.entries.set(key, { count: 1, resetAt: now + this.windowMs });
      return true;
    }

    entry.count++;
    return entry.count <= this.maxRequests;
  }

  /**
   * Get remaining requests for a key.
   */
  remaining(key: string): number {
    const now = Date.now();
    const entry = this.entries.get(key);

    if (!entry || now >= entry.resetAt) {
      return this.maxRequests;
    }

    return Math.max(0, this.maxRequests - entry.count);
  }

  private cleanup(): void {
    const now = Date.now();
    for (const [key, entry] of this.entries) {
      if (now >= entry.resetAt) {
        this.entries.delete(key);
      }
    }
  }

  destroy(): void {
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer);
      this.cleanupTimer = undefined;
    }
    this.entries.clear();
  }
}
