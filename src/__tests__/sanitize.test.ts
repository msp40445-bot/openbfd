import { describe, it, expect } from "vitest";
import {
  stripHtml,
  stripControlChars,
  escapeHtml,
  truncate,
  isValidIp,
  isSafeUrl,
} from "../security/sanitize.js";

describe("stripHtml", () => {
  it("removes HTML tags", () => {
    expect(stripHtml("<b>hello</b>")).toBe("hello");
    expect(stripHtml("<script>alert('xss')</script>")).toBe("alert('xss')");
  });

  it("returns plain text unchanged", () => {
    expect(stripHtml("hello world")).toBe("hello world");
  });
});

describe("stripControlChars", () => {
  it("removes control characters", () => {
    expect(stripControlChars("hello\x00world")).toBe("helloworld");
    expect(stripControlChars("test\x07value")).toBe("testvalue");
  });

  it("preserves newlines and tabs", () => {
    expect(stripControlChars("hello\nworld")).toBe("hello\nworld");
    expect(stripControlChars("hello\tworld")).toBe("hello\tworld");
  });
});

describe("escapeHtml", () => {
  it("escapes HTML entities", () => {
    expect(escapeHtml("<script>")).toBe("&lt;script&gt;");
    expect(escapeHtml('"quotes"')).toBe("&quot;quotes&quot;");
    expect(escapeHtml("a & b")).toBe("a &amp; b");
  });
});

describe("truncate", () => {
  it("truncates long strings", () => {
    expect(truncate("hello world", 5)).toBe("hello...");
  });

  it("returns short strings unchanged", () => {
    expect(truncate("hi", 10)).toBe("hi");
  });
});

describe("isValidIp", () => {
  it("validates IPv4 addresses", () => {
    expect(isValidIp("127.0.0.1")).toBe(true);
    expect(isValidIp("192.168.1.1")).toBe(true);
    expect(isValidIp("999.999.999.999")).toBe(false);
  });

  it("validates IPv6 addresses", () => {
    expect(isValidIp("::1")).toBe(true);
  });

  it("rejects invalid IPs", () => {
    expect(isValidIp("not-an-ip")).toBe(false);
    expect(isValidIp("")).toBe(false);
  });
});

describe("isSafeUrl", () => {
  it("allows http and https URLs", () => {
    expect(isSafeUrl("http://example.com")).toBe(true);
    expect(isSafeUrl("https://example.com")).toBe(true);
  });

  it("allows WebSocket URLs", () => {
    expect(isSafeUrl("ws://localhost:18789")).toBe(true);
    expect(isSafeUrl("wss://example.com")).toBe(true);
  });

  it("rejects dangerous protocols", () => {
    expect(isSafeUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeUrl("data:text/html,<h1>hi</h1>")).toBe(false);
  });

  it("rejects invalid URLs", () => {
    expect(isSafeUrl("not a url")).toBe(false);
  });
});
