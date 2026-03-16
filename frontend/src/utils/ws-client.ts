/**
 * WebSocket client for OpenBFD Gateway.
 * Handles connection, reconnection, authentication, and message routing.
 */

export type MessageHandler = (message: WsMessage) => void;

export interface WsMessage {
  type: string;
  id?: string;
  payload?: Record<string, unknown>;
}

export interface WsClientOptions {
  url?: string;
  authToken?: string;
  onMessage?: MessageHandler;
  onConnect?: () => void;
  onDisconnect?: () => void;
  onError?: (error: string) => void;
  reconnect?: boolean;
  maxReconnectAttempts?: number;
}

export class WsClient {
  private ws: WebSocket | null = null;
  private url: string;
  private authToken: string | undefined;
  private handlers: Map<string, MessageHandler[]> = new Map();
  private pendingRequests: Map<string, (msg: WsMessage) => void> = new Map();
  private reconnectAttempts = 0;
  private maxReconnectAttempts: number;
  private reconnectEnabled: boolean;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private messageId = 0;

  public connected = false;
  public authenticated = false;
  public sessionId: string | null = null;

  private onConnect?: () => void;
  private onDisconnect?: () => void;
  private onError?: (error: string) => void;

  constructor(opts: WsClientOptions = {}) {
    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    this.url = opts.url ?? `${protocol}//${window.location.host}/ws`;
    this.authToken = opts.authToken;
    this.reconnectEnabled = opts.reconnect ?? true;
    this.maxReconnectAttempts = opts.maxReconnectAttempts ?? 10;
    this.onConnect = opts.onConnect;
    this.onDisconnect = opts.onDisconnect;
    this.onError = opts.onError;

    if (opts.onMessage) {
      this.on("*", opts.onMessage);
    }
  }

  connect(): void {
    if (this.ws?.readyState === WebSocket.OPEN) return;

    try {
      this.ws = new WebSocket(this.url);

      this.ws.onopen = () => {
        this.connected = true;
        this.reconnectAttempts = 0;
      };

      this.ws.onmessage = (event) => {
        try {
          const message = JSON.parse(event.data as string) as WsMessage;
          this.handleMessage(message);
        } catch {
          this.onError?.("Failed to parse server message");
        }
      };

      this.ws.onclose = () => {
        this.connected = false;
        this.authenticated = false;
        this.onDisconnect?.();
        this.scheduleReconnect();
      };

      this.ws.onerror = () => {
        this.onError?.("WebSocket connection error");
      };
    } catch (err) {
      this.onError?.(`Connection failed: ${String(err)}`);
      this.scheduleReconnect();
    }
  }

  private handleMessage(message: WsMessage): void {
    // Handle connection handshake
    if (message.type === "connected") {
      const payload = message.payload as { sessionId?: string; requiresAuth?: boolean };
      this.sessionId = payload?.sessionId ?? null;

      if (payload?.requiresAuth && this.authToken) {
        this.send({ type: "auth", payload: { token: this.authToken } });
      } else if (!payload?.requiresAuth) {
        this.authenticated = true;
        this.onConnect?.();
      }
      return;
    }

    if (message.type === "auth.success") {
      this.authenticated = true;
      this.onConnect?.();
      return;
    }

    if (message.type === "auth.failed") {
      const payload = message.payload as { message?: string };
      this.onError?.(`Authentication failed: ${payload?.message ?? "unknown error"}`);
      return;
    }

    // Handle pending request responses
    if (message.id) {
      const pending = this.pendingRequests.get(message.id);
      if (pending) {
        pending(message);
        this.pendingRequests.delete(message.id);
      }
    }

    // Notify handlers
    const typeHandlers = this.handlers.get(message.type);
    if (typeHandlers) {
      for (const handler of typeHandlers) handler(message);
    }

    const wildcardHandlers = this.handlers.get("*");
    if (wildcardHandlers) {
      for (const handler of wildcardHandlers) handler(message);
    }
  }

  on(type: string, handler: MessageHandler): () => void {
    const existing = this.handlers.get(type) ?? [];
    existing.push(handler);
    this.handlers.set(type, existing);

    return () => {
      const handlers = this.handlers.get(type);
      if (handlers) {
        const idx = handlers.indexOf(handler);
        if (idx !== -1) handlers.splice(idx, 1);
      }
    };
  }

  send(message: Omit<WsMessage, "id"> & { id?: string }): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      this.onError?.("Not connected");
      return;
    }
    this.ws.send(JSON.stringify(message));
  }

  async request(message: Omit<WsMessage, "id">): Promise<WsMessage> {
    const id = `req-${++this.messageId}`;
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.pendingRequests.delete(id);
        reject(new Error("Request timeout"));
      }, 30_000);

      this.pendingRequests.set(id, (response) => {
        clearTimeout(timeout);
        resolve(response);
      });

      this.send({ ...message, id });
    });
  }

  async chat(content: string, model?: string): Promise<WsMessage> {
    return this.request({ type: "chat", payload: { content, model } });
  }

  async listModels(): Promise<WsMessage> {
    return this.request({ type: "models.list" });
  }

  async modelsStatus(): Promise<WsMessage> {
    return this.request({ type: "models.status" });
  }

  selectModel(model: string): void {
    this.send({ type: "models.select", payload: { model } });
  }

  async securityAudit(): Promise<WsMessage> {
    return this.request({ type: "security.audit" });
  }

  async systemOverview(): Promise<WsMessage> {
    return this.request({ type: "system.overview" });
  }

  async listSessions(): Promise<WsMessage> {
    return this.request({ type: "sessions.list" });
  }

  private scheduleReconnect(): void {
    if (!this.reconnectEnabled || this.reconnectAttempts >= this.maxReconnectAttempts) return;

    const delay = Math.min(1000 * Math.pow(2, this.reconnectAttempts), 30_000);
    this.reconnectAttempts++;

    this.reconnectTimer = setTimeout(() => {
      this.connect();
    }, delay);
  }

  disconnect(): void {
    this.reconnectEnabled = false;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      this.ws.close(1000, "Client disconnect");
      this.ws = null;
    }
    this.connected = false;
    this.authenticated = false;
  }
}
