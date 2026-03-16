/**
 * WebSocket Gateway Server for OpenBFD.
 *
 * Handles WebSocket connections, authentication, session management,
 * and message routing. All connections are authenticated before
 * any data is exchanged.
 */

import type { Server as HttpServer, IncomingMessage, ServerResponse } from "node:http";
import { WebSocketServer, WebSocket } from "ws";
import { randomUUID } from "node:crypto";
import { timingSafeEqual } from "node:crypto";
import type { OpenBFDConfig } from "../types/config.js";
import { RateLimiter } from "../security/rate-limiter.js";
import { logger } from "../utils/logger.js";

interface Session {
  id: string;
  ws: WebSocket;
  clientIp: string;
  authenticated: boolean;
  createdAt: number;
  lastActivity: number;
  messageCount: number;
}

interface ChatMessage {
  role: "user" | "assistant" | "system";
  content: string;
  timestamp: string;
}

interface WsMessage {
  type: string;
  id?: string;
  payload?: Record<string, unknown>;
}

export class GatewayServer {
  private readonly wss: WebSocketServer;
  private readonly sessions = new Map<string, Session>();
  private readonly config: OpenBFDConfig;
  private readonly rateLimiter: RateLimiter;
  private readonly chatHistories = new Map<string, ChatMessage[]>();
  private cleanupTimer: ReturnType<typeof setInterval> | undefined;

  constructor(opts: { server: HttpServer; config: OpenBFDConfig }) {
    this.config = opts.config;
    this.rateLimiter = new RateLimiter({
      maxRequests: opts.config.gateway.rateLimitPerMinute,
    });

    this.wss = new WebSocketServer({
      server: opts.server,
      path: "/ws",
      maxPayload: opts.config.security.maxBodySize,
    });

    this.wss.on("connection", (ws, req) => this.handleConnection(ws, req));

    // Session cleanup every 5 minutes
    this.cleanupTimer = setInterval(() => this.cleanupSessions(), 5 * 60 * 1000);
    if (this.cleanupTimer.unref) {
      this.cleanupTimer.unref();
    }

    logger.info("WebSocket gateway initialized");
  }

  private handleConnection(ws: WebSocket, req: IncomingMessage): void {
    const clientIp = req.socket.remoteAddress ?? "unknown";

    // Rate limiting check
    if (!this.rateLimiter.check(clientIp)) {
      logger.warn(`Rate limit exceeded for ${clientIp}`);
      ws.close(1008, "Rate limit exceeded");
      return;
    }

    // Max connections check
    if (this.sessions.size >= this.config.gateway.maxConnections) {
      logger.warn("Max connections reached, rejecting new connection");
      ws.close(1013, "Server at capacity");
      return;
    }

    const sessionId = randomUUID();
    const requiresAuth = !!(this.config.gateway.authToken || this.config.gateway.authPassword);

    const session: Session = {
      id: sessionId,
      ws,
      clientIp,
      authenticated: !requiresAuth, // auto-authenticated if no auth configured
      createdAt: Date.now(),
      lastActivity: Date.now(),
      messageCount: 0,
    };

    this.sessions.set(sessionId, session);
    this.chatHistories.set(sessionId, []);

    if (this.config.security.requestLogging) {
      logger.info(`New connection: ${sessionId} from ${clientIp}`);
    }

    // Send welcome message
    this.send(ws, {
      type: "connected",
      payload: {
        sessionId,
        requiresAuth,
        version: "1.0.0",
      },
    });

    ws.on("message", (data) => {
      try {
        const message = JSON.parse(data.toString()) as WsMessage;
        session.lastActivity = Date.now();
        session.messageCount++;
        this.handleMessage(session, message);
      } catch {
        this.send(ws, { type: "error", payload: { message: "Invalid JSON" } });
      }
    });

    ws.on("close", () => {
      if (this.config.security.requestLogging) {
        logger.info(`Connection closed: ${sessionId}`);
      }
      this.sessions.delete(sessionId);
      // Keep chat history for potential reconnection
    });

    ws.on("error", (err) => {
      logger.error(`WebSocket error for ${sessionId}: ${err.message}`);
    });
  }

  private handleMessage(session: Session, message: WsMessage): void {
    // Authentication gate
    if (!session.authenticated) {
      if (message.type === "auth") {
        this.handleAuth(session, message);
        return;
      }
      this.send(session.ws, {
        type: "error",
        payload: { message: "Authentication required. Send { type: 'auth', payload: { token: '...' } }" },
      });
      return;
    }

    switch (message.type) {
      case "chat":
        this.handleChat(session, message);
        break;
      case "ping":
        this.send(session.ws, { type: "pong", id: message.id });
        break;
      case "sessions.list":
        this.handleSessionsList(session);
        break;
      case "session.history":
        this.handleSessionHistory(session, message);
        break;
      case "config.get":
        this.handleConfigGet(session);
        break;
      case "health":
        this.send(session.ws, {
          type: "health",
          payload: {
            status: "ok",
            connections: this.sessions.size,
            uptime: process.uptime(),
            memory: process.memoryUsage().heapUsed,
          },
        });
        break;
      default:
        this.send(session.ws, {
          type: "error",
          payload: { message: `Unknown message type: ${message.type}` },
        });
    }
  }

  private handleAuth(session: Session, message: WsMessage): void {
    const payload = message.payload as { token?: string; password?: string } | undefined;

    if (!payload) {
      this.send(session.ws, { type: "auth.failed", payload: { message: "No credentials provided" } });
      return;
    }

    let authenticated = false;

    if (this.config.gateway.authToken && payload.token) {
      authenticated = safeCompare(payload.token, this.config.gateway.authToken);
    } else if (this.config.gateway.authPassword && payload.password) {
      authenticated = safeCompare(payload.password, this.config.gateway.authPassword);
    }

    if (authenticated) {
      session.authenticated = true;
      this.send(session.ws, { type: "auth.success", payload: { sessionId: session.id } });
      logger.info(`Client authenticated: ${session.id}`);
    } else {
      this.send(session.ws, { type: "auth.failed", payload: { message: "Invalid credentials" } });
      logger.warn(`Authentication failed for ${session.id} from ${session.clientIp}`);
    }
  }

  private handleChat(session: Session, message: WsMessage): void {
    const payload = message.payload as { content?: string; model?: string } | undefined;
    const content = payload?.content;

    if (!content || typeof content !== "string" || content.trim().length === 0) {
      this.send(session.ws, { type: "error", payload: { message: "Empty message content" } });
      return;
    }

    // Sanitize input - strip potential control characters
    const sanitized = content.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "");

    const userMessage: ChatMessage = {
      role: "user",
      content: sanitized,
      timestamp: new Date().toISOString(),
    };

    const history = this.chatHistories.get(session.id) ?? [];
    history.push(userMessage);

    // Acknowledge receipt
    this.send(session.ws, {
      type: "chat.received",
      id: message.id,
      payload: { timestamp: userMessage.timestamp },
    });

    // Generate response (placeholder - connect to actual LLM provider)
    const assistantMessage: ChatMessage = {
      role: "assistant",
      content: this.generateResponse(sanitized, history),
      timestamp: new Date().toISOString(),
    };

    history.push(assistantMessage);
    this.chatHistories.set(session.id, history);

    // Send response
    this.send(session.ws, {
      type: "chat.response",
      id: message.id,
      payload: {
        content: assistantMessage.content,
        timestamp: assistantMessage.timestamp,
        model: this.config.model.model,
      },
    });
  }

  private generateResponse(input: string, _history: ChatMessage[]): string {
    // Built-in responses for demo/testing without API key
    if (!this.config.model.apiKey) {
      const lower = input.toLowerCase();
      if (lower.includes("hello") || lower.includes("hi")) {
        return "Hello! I'm OpenBFD, your secure AI assistant. I'm running in demo mode since no API key is configured. Set OPENAI_API_KEY or ANTHROPIC_API_KEY to enable full AI responses.";
      }
      if (lower.includes("help")) {
        return "Available commands:\n- Type any message to chat\n- /status - View gateway status\n- /sessions - List active sessions\n- /config - View current configuration\n\nTo enable AI responses, set your API key in the environment.";
      }
      if (lower.includes("status")) {
        return `Gateway Status:\n- Connections: ${this.sessions.size}\n- Uptime: ${Math.round(process.uptime())}s\n- Memory: ${Math.round(process.memoryUsage().heapUsed / 1024 / 1024)}MB\n- Model: ${this.config.model.model} (unconfigured)`;
      }
      return `Echo: ${input}\n\n(Demo mode - set OPENAI_API_KEY to enable AI responses)`;
    }

    // With API key configured, this would call the LLM provider
    // For now, return a placeholder indicating the provider is ready
    return `[${this.config.model.provider}/${this.config.model.model}] Processing: "${input.slice(0, 50)}${input.length > 50 ? "..." : ""}"`;
  }

  private handleSessionsList(session: Session): void {
    const sessions = Array.from(this.sessions.values()).map((s) => ({
      id: s.id,
      clientIp: s.clientIp,
      authenticated: s.authenticated,
      createdAt: new Date(s.createdAt).toISOString(),
      lastActivity: new Date(s.lastActivity).toISOString(),
      messageCount: s.messageCount,
    }));

    this.send(session.ws, { type: "sessions.list", payload: { sessions } });
  }

  private handleSessionHistory(session: Session, message: WsMessage): void {
    const payload = message.payload as { sessionId?: string } | undefined;
    const targetId = payload?.sessionId ?? session.id;
    const history = this.chatHistories.get(targetId) ?? [];

    this.send(session.ws, {
      type: "session.history",
      payload: { sessionId: targetId, messages: history },
    });
  }

  private handleConfigGet(session: Session): void {
    // Return safe config (no secrets)
    this.send(session.ws, {
      type: "config",
      payload: {
        gateway: {
          bind: this.config.gateway.bind,
          port: this.config.gateway.port,
          maxConnections: this.config.gateway.maxConnections,
          rateLimitPerMinute: this.config.gateway.rateLimitPerMinute,
          hasAuth: !!(this.config.gateway.authToken || this.config.gateway.authPassword),
        },
        model: {
          provider: this.config.model.provider,
          model: this.config.model.model,
          hasApiKey: !!this.config.model.apiKey,
          maxTokens: this.config.model.maxTokens,
        },
        security: {
          cspEnabled: this.config.security.cspEnabled,
          corsEnabled: this.config.security.corsEnabled,
          requestLogging: this.config.security.requestLogging,
        },
      },
    });
  }

  handleHttpRequest(req: IncomingMessage, res: ServerResponse): void {
    const url = req.url ?? "";

    if (url === "/api/health") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          status: "ok",
          connections: this.sessions.size,
          uptime: process.uptime(),
        }),
      );
      return;
    }

    if (url === "/api/config") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          model: {
            provider: this.config.model.provider,
            model: this.config.model.model,
            hasApiKey: !!this.config.model.apiKey,
          },
          gateway: {
            bind: this.config.gateway.bind,
            port: this.config.gateway.port,
          },
        }),
      );
      return;
    }

    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "Not found" }));
  }

  private send(ws: WebSocket, message: WsMessage): void {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(message));
    }
  }

  private cleanupSessions(): void {
    const now = Date.now();
    const timeout = this.config.session.timeoutMs;

    for (const [id, session] of this.sessions) {
      if (now - session.lastActivity > timeout) {
        logger.info(`Cleaning up idle session: ${id}`);
        session.ws.close(1000, "Session timeout");
        this.sessions.delete(id);
      }
    }
  }

  close(): void {
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer);
      this.cleanupTimer = undefined;
    }
    this.rateLimiter.destroy();
    for (const session of this.sessions.values()) {
      session.ws.close(1001, "Server shutting down");
    }
    this.sessions.clear();
    this.wss.close();
    logger.info("Gateway server closed");
  }
}

/**
 * Timing-safe string comparison to prevent timing attacks on auth tokens.
 */
function safeCompare(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  try {
    return timingSafeEqual(Buffer.from(a), Buffer.from(b));
  } catch {
    return false;
  }
}
