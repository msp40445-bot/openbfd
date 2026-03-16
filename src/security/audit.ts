/**
 * Security audit module for OpenBFD.
 *
 * Runs on startup and can be invoked via CLI to check for common
 * misconfigurations, exposed ports, weak auth, and unsafe defaults.
 */

import type { OpenBFDConfig, AuditResult, AuditIssue } from "../types/config.js";

export function runSecurityAudit(config: OpenBFDConfig): AuditResult {
  const issues: AuditIssue[] = [];

  // Check: Gateway binding to non-loopback without auth
  if (config.gateway.bind !== "127.0.0.1" && config.gateway.bind !== "::1") {
    if (!config.gateway.authToken && !config.gateway.authPassword) {
      issues.push({
        severity: "critical",
        category: "network",
        message: `Gateway binds to ${config.gateway.bind} without authentication. Anyone on the network can access it.`,
        remediation: "Set OPENBFD_AUTH_TOKEN or OPENBFD_AUTH_PASSWORD, or bind to 127.0.0.1",
      });
    } else {
      issues.push({
        severity: "info",
        category: "network",
        message: `Gateway binds to ${config.gateway.bind} (non-loopback). Ensure firewall rules are in place.`,
        remediation: "Verify firewall allows only trusted sources to reach the gateway port",
      });
    }
  }

  // Check: Weak or missing auth token
  if (config.gateway.authToken) {
    if (config.gateway.authToken.length < 32) {
      issues.push({
        severity: "high",
        category: "auth",
        message: "Gateway auth token is shorter than 32 characters",
        remediation: "Generate a strong token: openssl rand -hex 32",
      });
    }
    if (config.gateway.authToken === "change-me-to-a-long-random-token") {
      issues.push({
        severity: "critical",
        category: "auth",
        message: "Gateway auth token is set to the example default value",
        remediation: "Generate a unique token: openssl rand -hex 32",
      });
    }
  }

  // Check: CSP disabled
  if (!config.security.cspEnabled) {
    issues.push({
      severity: "medium",
      category: "headers",
      message: "Content Security Policy headers are disabled",
      remediation: "Set OPENBFD_CSP_ENABLED=true unless you have a specific reason to disable",
    });
  }

  // Check: CORS too permissive
  if (config.security.corsOrigins.includes("*")) {
    issues.push({
      severity: "high",
      category: "cors",
      message: "CORS allows all origins (*). This is insecure for production.",
      remediation: "Set OPENBFD_CORS_ORIGINS to specific trusted origins",
    });
  }

  // Check: Rate limiting disabled or too high
  if (config.gateway.rateLimitPerMinute > 1000) {
    issues.push({
      severity: "low",
      category: "rate-limit",
      message: `Rate limit is very high (${config.gateway.rateLimitPerMinute}/min). Consider lowering for DoS protection.`,
      remediation: "Set OPENBFD_RATE_LIMIT to a reasonable value (e.g., 60-120)",
    });
  }

  // Check: Session persistence without secure storage
  if (config.session.persist && config.session.storageDir.startsWith("/tmp")) {
    issues.push({
      severity: "medium",
      category: "storage",
      message: "Session persistence uses /tmp which may be world-readable",
      remediation: "Set OPENBFD_SESSION_DIR to a secure, user-owned directory",
    });
  }

  // Check: Large body size limit
  if (config.security.maxBodySize > 50 * 1024 * 1024) {
    issues.push({
      severity: "low",
      category: "limits",
      message: `Max body size is very large (${Math.round(config.security.maxBodySize / 1024 / 1024)}MB)`,
      remediation: "Consider lowering OPENBFD_MAX_BODY_SIZE to prevent abuse",
    });
  }

  // Check: API key present
  if (!config.model.apiKey) {
    issues.push({
      severity: "info",
      category: "model",
      message: "No AI model API key configured. Chat features will not work.",
      remediation: "Set OPENAI_API_KEY or ANTHROPIC_API_KEY environment variable",
    });
  }

  return {
    timestamp: new Date().toISOString(),
    issues,
    passed: !issues.some((i) => i.severity === "critical" || i.severity === "high"),
  };
}
