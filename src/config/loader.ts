/**
 * Configuration loader for OpenBFD.
 *
 * Priority (highest to lowest):
 * 1. Environment variables
 * 2. .env file
 * 3. Default values
 *
 * API keys are ONLY loaded from environment variables, never from config files.
 */

import type { OpenBFDConfig } from "../types/config.js";

function envStr(key: string, fallback: string): string {
  return process.env[key] ?? fallback;
}

function envInt(key: string, fallback: number): number {
  const val = process.env[key];
  if (val === undefined) return fallback;
  const parsed = parseInt(val, 10);
  return Number.isNaN(parsed) ? fallback : parsed;
}

function envFloat(key: string, fallback: number): number {
  const val = process.env[key];
  if (val === undefined) return fallback;
  const parsed = parseFloat(val);
  return Number.isNaN(parsed) ? fallback : parsed;
}

function envBool(key: string, fallback: boolean): boolean {
  const val = process.env[key];
  if (val === undefined) return fallback;
  return val === "true" || val === "1";
}

export function loadConfig(): OpenBFDConfig {
  return {
    gateway: {
      bind: envStr("OPENBFD_BIND", "127.0.0.1"),
      port: envInt("OPENBFD_PORT", 18789),
      authToken: process.env["OPENBFD_AUTH_TOKEN"],
      authPassword: process.env["OPENBFD_AUTH_PASSWORD"],
      maxConnections: envInt("OPENBFD_MAX_CONNECTIONS", 100),
      rateLimitPerMinute: envInt("OPENBFD_RATE_LIMIT", 60),
    },
    security: {
      cspEnabled: envBool("OPENBFD_CSP_ENABLED", true),
      corsEnabled: envBool("OPENBFD_CORS_ENABLED", true),
      corsOrigins: envStr("OPENBFD_CORS_ORIGINS", "").split(",").filter(Boolean),
      requestLogging: envBool("OPENBFD_REQUEST_LOGGING", true),
      enforceLoopback: envBool("OPENBFD_ENFORCE_LOOPBACK", true),
      maxBodySize: envInt("OPENBFD_MAX_BODY_SIZE", 10 * 1024 * 1024), // 10MB
    },
    model: {
      provider: envStr("OPENBFD_MODEL_PROVIDER", "ollama"),
      model: envStr("OPENBFD_MODEL", "llama3.2:1b"),
      apiKey: process.env["OPENAI_API_KEY"] ?? process.env["ANTHROPIC_API_KEY"],
      maxTokens: envInt("OPENBFD_MAX_TOKENS", 4096),
      temperature: envFloat("OPENBFD_TEMPERATURE", 0.7),
      ollamaBaseUrl: envStr("OPENBFD_OLLAMA_URL", "http://127.0.0.1:11434"),
    },
    session: {
      maxSessions: envInt("OPENBFD_MAX_SESSIONS", 50),
      timeoutMs: envInt("OPENBFD_SESSION_TIMEOUT_MS", 30 * 60 * 1000), // 30 min
      persist: envBool("OPENBFD_SESSION_PERSIST", false),
      storageDir: envStr("OPENBFD_SESSION_DIR", ".openbfd/sessions"),
    },
  };
}
