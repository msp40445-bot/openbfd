/**
 * Input sanitization utilities for OpenBFD.
 *
 * Prevents XSS, injection, and other input-based attacks.
 * All user input passes through these before processing.
 */

/** Strip HTML tags from a string */
export function stripHtml(input: string): string {
  return input.replace(/<[^>]*>/g, "");
}

/** Remove control characters (except newline, tab) */
export function stripControlChars(input: string): string {
  return input.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "");
}

/** Escape HTML entities for safe display */
export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#x27;");
}

/** Validate that a string is a safe file path (no traversal) */
export function isSafePath(path: string, baseDir: string): boolean {
  const resolved = new URL(path, `file://${baseDir}/`).pathname;
  return resolved.startsWith(baseDir);
}

/** Truncate a string to a maximum length */
export function truncate(input: string, maxLength: number): string {
  if (input.length <= maxLength) return input;
  return input.slice(0, maxLength) + "...";
}

/** Validate an IP address format */
export function isValidIp(ip: string): boolean {
  // IPv4
  if (/^(\d{1,3}\.){3}\d{1,3}$/.test(ip)) {
    return ip.split(".").every((octet) => {
      const n = parseInt(octet, 10);
      return n >= 0 && n <= 255;
    });
  }
  // IPv6 (simplified check)
  if (ip.includes(":")) {
    return /^([0-9a-fA-F]{0,4}:){2,7}[0-9a-fA-F]{0,4}$/.test(ip) || ip === "::1";
  }
  return false;
}

/** Check if a URL is safe (no javascript:, data:, etc.) */
export function isSafeUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:" || parsed.protocol === "ws:" || parsed.protocol === "wss:";
  } catch {
    return false;
  }
}
