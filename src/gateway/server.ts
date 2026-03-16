/**
 * WebSocket Gateway Server for OpenBFD.
 *
 * Handles WebSocket connections, authentication, session management,
 * message routing, and Ollama local model integration.
 * Inspired by OpenClaw's gateway patterns, simplified for security-first local use.
 */

import type { Server as HttpServer, IncomingMessage, ServerResponse } from "node:http";
import { WebSocketServer, WebSocket } from "ws";
import { randomUUID } from "node:crypto";
import { timingSafeEqual } from "node:crypto";
import type { OpenBFDConfig } from "../types/config.js";
import { RateLimiter } from "../security/rate-limiter.js";
import { runSecurityAudit } from "../security/audit.js";
import {
  fetchOllamaModels,
  ollamaChatStream,
  checkOllamaHealth,
  formatModelSize,
  resolveOllamaBaseUrl,
} from "../ollama/client.js";
import type { OllamaChatMessage, OllamaModel } from "../ollama/client.js";
import { logger } from "../utils/logger.js";

interface Session {
  id: string;
  ws: WebSocket;
  clientIp: string;
  authenticated: boolean;
  createdAt: number;
  lastActivity: number;
  messageCount: number;
  selectedModel: string | null;
}

interface ChatMessage {
  role: "user" | "assistant" | "system";
  content: string;
  timestamp: string;
  model?: string;
  tokens?: { prompt: number; completion: number };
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
  private readonly startedAt = Date.now();
  private cleanupTimer: ReturnType<typeof setInterval> | undefined;

  // Cached Ollama state
  private ollamaModels: OllamaModel[] = [];
  private ollamaReachable = false;
  private ollamaLastCheck = 0;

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

    this.cleanupTimer = setInterval(() => this.cleanupSessions(), 5 * 60 * 1000);
    if (this.cleanupTimer.unref) {
      this.cleanupTimer.unref();
    }

    // Initial Ollama check
    void this.refreshOllamaModels();

    logger.info("WebSocket gateway initialized");
  }

  private async refreshOllamaModels(): Promise<void> {
    const now = Date.now();
    if (now - this.ollamaLastCheck < 30_000) return;
    this.ollamaLastCheck = now;

    const baseUrl = resolveOllamaBaseUrl(this.config.model.ollamaBaseUrl);
    const status = await fetchOllamaModels(baseUrl);
    this.ollamaReachable = status.reachable;
    this.ollamaModels = status.models;

    if (status.reachable) {
      logger.info(`Ollama connected: ${status.models.length} model(s) available`);
    }
  }

  private handleConnection(ws: WebSocket, req: IncomingMessage): void {
    const clientIp = req.socket.remoteAddress ?? "unknown";

    if (!this.rateLimiter.check(clientIp)) {
      logger.warn(`Rate limit exceeded for ${clientIp}`);
      ws.close(1008, "Rate limit exceeded");
      return;
    }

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
      authenticated: !requiresAuth,
      createdAt: Date.now(),
      lastActivity: Date.now(),
      messageCount: 0,
      selectedModel: null,
    };

    this.sessions.set(sessionId, session);
    this.chatHistories.set(sessionId, []);

    if (this.config.security.requestLogging) {
      logger.info(`New connection: ${sessionId} from ${clientIp}`);
    }

    this.send(ws, {
      type: "connected",
      payload: {
        sessionId,
        requiresAuth,
        version: "1.0.0",
        ollamaConnected: this.ollamaReachable,
        modelCount: this.ollamaModels.length,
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
    });

    ws.on("error", (err) => {
      logger.error(`WebSocket error for ${sessionId}: ${err.message}`);
    });
  }

  private handleMessage(session: Session, message: WsMessage): void {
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
        void this.handleChat(session, message);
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
      case "models.list":
        void this.handleModelsList(session, message);
        break;
      case "models.status":
        void this.handleModelsStatus(session, message);
        break;
      case "models.select":
        this.handleModelSelect(session, message);
        break;
      case "security.audit":
        this.handleSecurityAudit(session, message);
        break;
      case "system.overview":
        void this.handleSystemOverview(session, message);
        break;
      case "health":
        this.send(session.ws, {
          type: "health",
          id: message.id,
          payload: {
            status: "ok",
            connections: this.sessions.size,
            uptime: process.uptime(),
            memory: process.memoryUsage().heapUsed,
            ollamaConnected: this.ollamaReachable,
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

  private async handleChat(session: Session, message: WsMessage): Promise<void> {
    const payload = message.payload as { content?: string; model?: string } | undefined;
    const content = payload?.content;

    if (!content || typeof content !== "string" || content.trim().length === 0) {
      this.send(session.ws, { type: "error", payload: { message: "Empty message content" } });
      return;
    }

    const sanitized = content.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "");
    const selectedModel = payload?.model ?? session.selectedModel ?? this.config.model.model;

    const userMessage: ChatMessage = {
      role: "user",
      content: sanitized,
      timestamp: new Date().toISOString(),
    };

    const history = this.chatHistories.get(session.id) ?? [];
    history.push(userMessage);

    this.send(session.ws, {
      type: "chat.received",
      id: message.id,
      payload: { timestamp: userMessage.timestamp },
    });

    if (this.ollamaReachable && this.config.model.provider === "ollama") {
      await this.handleOllamaChat(session, message, history, selectedModel);
    } else {
      const assistantMessage: ChatMessage = {
        role: "assistant",
        content: this.generateDemoResponse(sanitized),
        timestamp: new Date().toISOString(),
        model: "demo",
      };
      history.push(assistantMessage);
      this.chatHistories.set(session.id, history);

      this.send(session.ws, {
        type: "chat.response",
        id: message.id,
        payload: {
          content: assistantMessage.content,
          timestamp: assistantMessage.timestamp,
          model: "demo",
          streaming: false,
        },
      });
    }
  }

  private async handleOllamaChat(
    session: Session,
    message: WsMessage,
    history: ChatMessage[],
    model: string,
  ): Promise<void> {
    const baseUrl = resolveOllamaBaseUrl(this.config.model.ollamaBaseUrl);

    const ollamaMessages: OllamaChatMessage[] = history.slice(-20).map((m) => ({
      role: m.role,
      content: m.content,
    }));

    try {
      let fullContent = "";
      let promptTokens = 0;
      let completionTokens = 0;

      for await (const chunk of ollamaChatStream(baseUrl, model, ollamaMessages, {
        maxTokens: this.config.model.maxTokens,
        temperature: this.config.model.temperature,
      })) {
        if (chunk.content) {
          fullContent += chunk.content;
          this.send(session.ws, {
            type: "chat.stream",
            id: message.id,
            payload: {
              chunk: chunk.content,
              done: chunk.done,
              model,
            },
          });
        }
        if (chunk.done) {
          promptTokens = chunk.promptTokens ?? 0;
          completionTokens = chunk.completionTokens ?? 0;
        }
      }

      const assistantMessage: ChatMessage = {
        role: "assistant",
        content: fullContent,
        timestamp: new Date().toISOString(),
        model,
        tokens: { prompt: promptTokens, completion: completionTokens },
      };
      history.push(assistantMessage);
      this.chatHistories.set(session.id, history);

      this.send(session.ws, {
        type: "chat.response",
        id: message.id,
        payload: {
          content: fullContent,
          timestamp: assistantMessage.timestamp,
          model,
          streaming: true,
          tokens: { prompt: promptTokens, completion: completionTokens },
        },
      });
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : String(err);
      logger.error(`Ollama chat error: ${errorMessage}`);

      const fallbackContent = `I couldn't reach the local model (${model}). Error: ${errorMessage}\n\nMake sure Ollama is running and the model "${model}" is pulled:\n` + "```\n" + `ollama pull ${model}\n` + "```";

      const assistantMessage: ChatMessage = {
        role: "assistant",
        content: fallbackContent,
        timestamp: new Date().toISOString(),
        model: "error",
      };
      history.push(assistantMessage);
      this.chatHistories.set(session.id, history);

      this.send(session.ws, {
        type: "chat.response",
        id: message.id,
        payload: {
          content: fallbackContent,
          timestamp: assistantMessage.timestamp,
          model: "error",
          error: errorMessage,
        },
      });
    }
  }

  private generateDemoResponse(input: string): string {
    const lower = input.toLowerCase();
    if (lower.includes("hello") || lower.includes("hi")) {
      return "Hello! I'm OpenBFD, your secure AI assistant.\n\nI'm running in **demo mode** because no local Ollama instance was detected.\n\nTo enable AI responses:\n1. Install [Ollama](https://ollama.com)\n2. Pull a small model: `ollama pull llama3.2:1b`\n3. Restart the gateway\n\nAll inference runs locally - zero data leaves your machine.";
    }
    if (lower.includes("help")) {
      return "**OpenBFD Commands:**\n- Type any message to chat\n- Use the **Models** tab to see available local models\n- Use the **Dashboard** to monitor system status\n- Use the **Security** tab to review audit results\n\n**Setup local AI:**\n1. Install Ollama: https://ollama.com\n2. Pull a model: `ollama pull llama3.2:1b`\n3. The gateway auto-detects running Ollama instances";
    }
    if (lower.includes("status")) {
      return `**Gateway Status:**\n- Connections: ${this.sessions.size}\n- Uptime: ${Math.round(process.uptime())}s\n- Memory: ${Math.round(process.memoryUsage().heapUsed / 1024 / 1024)}MB\n- Ollama: ${this.ollamaReachable ? "Connected" : "Not detected"}\n- Models: ${this.ollamaModels.length} available`;
    }
    return `Echo: ${input}\n\n*Demo mode - install Ollama and pull a model to enable AI responses*`;
  }

  private async handleModelsList(session: Session, message: WsMessage): Promise<void> {
    await this.refreshOllamaModels();

    this.send(session.ws, {
      type: "models.list",
      id: message.id,
      payload: {
        models: this.ollamaModels.map((m) => ({
          name: m.name,
          size: m.size,
          sizeFormatted: formatModelSize(m.size),
          family: m.details?.family ?? "unknown",
          parameterSize: m.details?.parameter_size ?? "unknown",
          quantization: m.details?.quantization_level ?? "unknown",
          format: m.details?.format ?? "unknown",
          modifiedAt: m.modified_at,
        })),
        reachable: this.ollamaReachable,
        selectedModel: session.selectedModel ?? this.config.model.model,
        defaultModel: this.config.model.model,
      },
    });
  }

  private async handleModelsStatus(session: Session, message: WsMessage): Promise<void> {
    const baseUrl = resolveOllamaBaseUrl(this.config.model.ollamaBaseUrl);
    const reachable = await checkOllamaHealth(baseUrl);
    this.ollamaReachable = reachable;

    this.send(session.ws, {
      type: "models.status",
      id: message.id,
      payload: {
        reachable,
        baseUrl,
        modelCount: this.ollamaModels.length,
        provider: this.config.model.provider,
      },
    });
  }

  private handleModelSelect(session: Session, message: WsMessage): void {
    const payload = message.payload as { model?: string } | undefined;
    if (payload?.model) {
      session.selectedModel = payload.model;
      this.send(session.ws, {
        type: "models.selected",
        id: message.id,
        payload: { model: payload.model },
      });
    }
  }

  private handleSecurityAudit(session: Session, message: WsMessage): void {
    const auditResult = runSecurityAudit(this.config);

    if (this.ollamaReachable) {
      auditResult.issues.push({
        severity: "info",
        category: "model",
        message: `Ollama connected with ${this.ollamaModels.length} model(s). All inference runs locally.`,
        remediation: "No action needed - local models are the most secure option",
      });
    } else {
      auditResult.issues.push({
        severity: "info",
        category: "model",
        message: "No local Ollama instance detected. Running in demo mode.",
        remediation: "Install Ollama (https://ollama.com) and pull a model for local AI inference",
      });
    }

    this.send(session.ws, {
      type: "security.audit",
      id: message.id,
      payload: {
        timestamp: auditResult.timestamp,
        passed: auditResult.passed,
        issues: auditResult.issues,
      },
    });
  }

  private async handleSystemOverview(session: Session, message: WsMessage): Promise<void> {
    await this.refreshOllamaModels();
    const auditResult = runSecurityAudit(this.config);
    const memUsage = process.memoryUsage();

    this.send(session.ws, {
      type: "system.overview",
      id: message.id,
      payload: {
        gateway: {
          bind: this.config.gateway.bind,
          port: this.config.gateway.port,
          uptime: process.uptime(),
          startedAt: new Date(this.startedAt).toISOString(),
          connections: this.sessions.size,
          maxConnections: this.config.gateway.maxConnections,
          hasAuth: !!(this.config.gateway.authToken || this.config.gateway.authPassword),
          rateLimitPerMinute: this.config.gateway.rateLimitPerMinute,
        },
        model: {
          provider: this.config.model.provider,
          defaultModel: this.config.model.model,
          ollamaBaseUrl: this.config.model.ollamaBaseUrl,
          ollamaReachable: this.ollamaReachable,
          availableModels: this.ollamaModels.map((m) => ({
            name: m.name,
            size: m.size,
            sizeFormatted: formatModelSize(m.size),
            family: m.details?.family,
            parameterSize: m.details?.parameter_size,
          })),
          maxTokens: this.config.model.maxTokens,
          temperature: this.config.model.temperature,
        },
        security: {
          cspEnabled: this.config.security.cspEnabled,
          corsEnabled: this.config.security.corsEnabled,
          enforceLoopback: this.config.security.enforceLoopback,
          requestLogging: this.config.security.requestLogging,
          auditPassed: auditResult.passed,
          auditIssues: auditResult.issues.length,
          criticalIssues: auditResult.issues.filter((i) => i.severity === "critical").length,
        },
        sessions: {
          active: this.sessions.size,
          max: this.config.session.maxSessions,
          timeoutMs: this.config.session.timeoutMs,
          persist: this.config.session.persist,
        },
        system: {
          nodeVersion: process.version,
          platform: process.platform,
          arch: process.arch,
          memoryUsed: memUsage.heapUsed,
          memoryTotal: memUsage.heapTotal,
          pid: process.pid,
        },
      },
    });
  }

  private handleSessionsList(session: Session): void {
    const sessions = Array.from(this.sessions.values()).map((s) => ({
      id: s.id,
      clientIp: s.clientIp,
      authenticated: s.authenticated,
      createdAt: new Date(s.createdAt).toISOString(),
      lastActivity: new Date(s.lastActivity).toISOString(),
      messageCount: s.messageCount,
      selectedModel: s.selectedModel,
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
          ollamaBaseUrl: this.config.model.ollamaBaseUrl,
          ollamaReachable: this.ollamaReachable,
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
      res.end(JSON.stringify({
        status: "ok",
        connections: this.sessions.size,
        uptime: process.uptime(),
        ollamaConnected: this.ollamaReachable,
      }));
      return;
    }

    if (url === "/api/config") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({
        model: {
          provider: this.config.model.provider,
          model: this.config.model.model,
          hasApiKey: !!this.config.model.apiKey,
          ollamaReachable: this.ollamaReachable,
        },
        gateway: {
          bind: this.config.gateway.bind,
          port: this.config.gateway.port,
        },
      }));
      return;
    }

    if (url === "/api/models") {
      void this.handleModelsHttp(res);
      return;
    }

    if (url === "/api/security-audit") {
      const auditResult = runSecurityAudit(this.config);
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(auditResult));
      return;
    }

    if (url === "/api/system") {
      void this.handleSystemHttp(res);
      return;
    }

    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "Not found" }));
  }

  private async handleModelsHttp(res: ServerResponse): Promise<void> {
    await this.refreshOllamaModels();
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({
      reachable: this.ollamaReachable,
      models: this.ollamaModels.map((m) => ({
        name: m.name,
        size: m.size,
        sizeFormatted: formatModelSize(m.size),
        family: m.details?.family,
        parameterSize: m.details?.parameter_size,
      })),
    }));
  }

  private async handleSystemHttp(res: ServerResponse): Promise<void> {
    await this.refreshOllamaModels();
    const auditResult = runSecurityAudit(this.config);
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({
      gateway: {
        bind: this.config.gateway.bind,
        port: this.config.gateway.port,
        uptime: process.uptime(),
        connections: this.sessions.size,
      },
      model: {
        provider: this.config.model.provider,
        defaultModel: this.config.model.model,
        ollamaReachable: this.ollamaReachable,
        modelCount: this.ollamaModels.length,
      },
      security: {
        auditPassed: auditResult.passed,
        issues: auditResult.issues.length,
      },
    }));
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
