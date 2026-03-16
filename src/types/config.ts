/**
 * OpenBFD Configuration Types
 *
 * All configuration is strongly typed. No 'any' types allowed.
 */

export type BindMode = "loopback" | "lan" | "custom";

export interface GatewayConfig {
  /** Network bind mode - defaults to loopback (127.0.0.1) for security */
  bind: string;
  /** Gateway port */
  port: number;
  /** Authentication token for gateway access */
  authToken: string | undefined;
  /** Authentication password (alternative to token) */
  authPassword: string | undefined;
  /** Maximum concurrent WebSocket connections */
  maxConnections: number;
  /** Request rate limit per minute per IP */
  rateLimitPerMinute: number;
}

export interface SecurityConfig {
  /** Enable Content Security Policy headers */
  cspEnabled: boolean;
  /** Enable CORS with strict origin checking */
  corsEnabled: boolean;
  /** Allowed CORS origins */
  corsOrigins: string[];
  /** Enable request logging */
  requestLogging: boolean;
  /** Block connections from non-loopback addresses when bind is loopback */
  enforceLoopback: boolean;
  /** Maximum request body size in bytes */
  maxBodySize: number;
}

export interface ModelConfig {
  /** Default model provider */
  provider: string;
  /** Model identifier */
  model: string;
  /** API key (loaded from environment, never stored in config file) */
  apiKey: string | undefined;
  /** Maximum tokens per response */
  maxTokens: number;
  /** Temperature for generation */
  temperature: number;
  /** Ollama base URL for local model inference */
  ollamaBaseUrl: string;
}

export interface SessionConfig {
  /** Maximum number of active sessions */
  maxSessions: number;
  /** Session timeout in milliseconds */
  timeoutMs: number;
  /** Enable session persistence to disk */
  persist: boolean;
  /** Session storage directory */
  storageDir: string;
}

export interface OpenBFDConfig {
  gateway: GatewayConfig;
  security: SecurityConfig;
  model: ModelConfig;
  session: SessionConfig;
}

export interface AuditIssue {
  severity: "critical" | "high" | "medium" | "low" | "info";
  message: string;
  category: string;
  remediation: string;
}

export interface AuditResult {
  timestamp: string;
  issues: AuditIssue[];
  passed: boolean;
}
