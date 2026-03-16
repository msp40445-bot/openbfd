/**
 * OpenBFD App Shell - Comprehensive AI Gateway Dashboard.
 *
 * Features inspired by OpenClaw's multi-channel gateway, adapted for
 * security-first local operation with Ollama models.
 *
 * Tabs: Chat, Dashboard, Models, Sessions, Security, Settings
 */

import { LitElement, html, css } from "lit";
import { customElement, state } from "lit/decorators.js";
import { WsClient } from "../utils/ws-client.js";

interface ChatMessage {
  role: "user" | "assistant" | "system";
  content: string;
  timestamp: string;
  pending?: boolean;
  model?: string;
  streaming?: boolean;
}

interface OllamaModelInfo {
  name: string;
  size: number;
  sizeFormatted: string;
  family: string;
  parameterSize: string;
  quantization: string;
  format: string;
  modifiedAt: string;
}

interface AuditIssue {
  severity: string;
  category: string;
  message: string;
  remediation: string;
}

interface SessionInfo {
  id: string;
  clientIp: string;
  authenticated: boolean;
  createdAt: string;
  lastActivity: string;
  messageCount: number;
  selectedModel: string | null;
}

type ViewMode = "chat" | "dashboard" | "models" | "sessions" | "security" | "settings";

@customElement("openbfd-app")
export class AppShell extends LitElement {
  @state() private messages: ChatMessage[] = [];
  @state() private inputValue = "";
  @state() private connected = false;
  @state() private authenticated = false;
  @state() private sessionId: string | null = null;
  @state() private currentView: ViewMode = "chat";
  @state() private sidebarOpen = true;
  @state() private theme: "dark" | "light" = "dark";
  @state() private connectionError = "";

  // Ollama / Models
  @state() private ollamaConnected = false;
  @state() private ollamaModels: OllamaModelInfo[] = [];
  @state() private selectedModel = "";
  @state() private defaultModel = "";
  @state() private streamingContent = "";

  // Dashboard
  @state() private systemOverview: Record<string, unknown> = {};

  // Security
  @state() private auditIssues: AuditIssue[] = [];
  @state() private auditPassed = true;
  @state() private auditTimestamp = "";

  // Sessions
  @state() private activeSessions: SessionInfo[] = [];

  private client: WsClient | null = null;

  connectedCallback() {
    super.connectedCallback();
    const saved = localStorage.getItem("openbfd-theme");
    if (saved === "light" || saved === "dark") {
      this.theme = saved;
    }
    document.documentElement.setAttribute("data-theme", this.theme);
    this.connectGateway();
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.client?.disconnect();
  }

  private connectGateway() {
    this.client = new WsClient({
      onConnect: () => {
        this.connected = true;
        this.authenticated = true;
        this.sessionId = this.client?.sessionId ?? null;
        this.connectionError = "";
        this.addSystemMessage("Connected to OpenBFD Gateway");
        // Fetch initial data
        void this.loadModels();
      },
      onDisconnect: () => {
        this.connected = false;
        this.authenticated = false;
      },
      onError: (error) => {
        this.connectionError = error;
      },
    });

    // Handle chat responses
    this.client.on("chat.response", (msg) => {
      const payload = msg.payload as {
        content?: string;
        timestamp?: string;
        model?: string;
        streaming?: boolean;
        tokens?: { prompt: number; completion: number };
      };
      this.messages = this.messages.filter((m) => !m.pending);
      this.streamingContent = "";
      this.messages = [
        ...this.messages,
        {
          role: "assistant",
          content: payload?.content ?? "",
          timestamp: payload?.timestamp ?? new Date().toISOString(),
          model: payload?.model,
        },
      ];
      this.scrollToBottom();
    });

    // Handle streaming chunks
    this.client.on("chat.stream", (msg) => {
      const payload = msg.payload as { chunk?: string; done?: boolean; model?: string };
      if (payload?.chunk) {
        this.streamingContent += payload.chunk;
        // Update the pending message with streaming content
        const pendingIdx = this.messages.findIndex((m) => m.pending);
        if (pendingIdx >= 0) {
          const updated = [...this.messages];
          updated[pendingIdx] = {
            ...updated[pendingIdx],
            content: this.streamingContent,
            streaming: true,
          };
          this.messages = updated;
          this.scrollToBottom();
        }
      }
    });

    this.client.on("connected", (msg) => {
      const payload = msg.payload as { ollamaConnected?: boolean; modelCount?: number };
      this.ollamaConnected = payload?.ollamaConnected ?? false;
    });

    this.client.connect();
  }

  private async loadModels() {
    if (!this.client) return;
    try {
      const resp = await this.client.listModels();
      const payload = resp.payload as {
        models?: OllamaModelInfo[];
        reachable?: boolean;
        selectedModel?: string;
        defaultModel?: string;
      };
      this.ollamaModels = (payload?.models ?? []) as OllamaModelInfo[];
      this.ollamaConnected = payload?.reachable ?? false;
      this.selectedModel = payload?.selectedModel ?? "";
      this.defaultModel = payload?.defaultModel ?? "";
    } catch { /* ignore */ }
  }

  private async loadDashboard() {
    if (!this.client) return;
    try {
      const resp = await this.client.systemOverview();
      this.systemOverview = (resp.payload ?? {}) as Record<string, unknown>;
    } catch { /* ignore */ }
  }

  private async loadSecurity() {
    if (!this.client) return;
    try {
      const resp = await this.client.securityAudit();
      const payload = resp.payload as {
        issues?: AuditIssue[];
        passed?: boolean;
        timestamp?: string;
      };
      this.auditIssues = (payload?.issues ?? []) as AuditIssue[];
      this.auditPassed = payload?.passed ?? true;
      this.auditTimestamp = payload?.timestamp ?? "";
    } catch { /* ignore */ }
  }

  private async loadSessions() {
    if (!this.client) return;
    try {
      const resp = await this.client.listSessions();
      const payload = resp.payload as { sessions?: SessionInfo[] };
      this.activeSessions = (payload?.sessions ?? []) as SessionInfo[];
    } catch { /* ignore */ }
  }

  private addSystemMessage(content: string) {
    this.messages = [
      ...this.messages,
      { role: "system", content, timestamp: new Date().toISOString() },
    ];
  }

  private async sendMessage() {
    const content = this.inputValue.trim();
    if (!content || !this.client) return;

    this.inputValue = "";
    this.streamingContent = "";

    this.messages = [
      ...this.messages,
      { role: "user", content, timestamp: new Date().toISOString() },
    ];

    this.messages = [
      ...this.messages,
      { role: "assistant", content: "", timestamp: "", pending: true },
    ];

    this.scrollToBottom();

    try {
      await this.client.chat(content, this.selectedModel || undefined);
    } catch {
      this.messages = this.messages.filter((m) => !m.pending);
      this.addSystemMessage("Failed to get response. Please try again.");
    }
  }

  private handleKeyDown(e: KeyboardEvent) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void this.sendMessage();
    }
  }

  private toggleTheme() {
    this.theme = this.theme === "dark" ? "light" : "dark";
    localStorage.setItem("openbfd-theme", this.theme);
    document.documentElement.setAttribute("data-theme", this.theme);
  }

  private scrollToBottom() {
    requestAnimationFrame(() => {
      const container = this.shadowRoot?.querySelector(".chat-messages");
      if (container) {
        container.scrollTop = container.scrollHeight;
      }
    });
  }

  private formatTime(timestamp: string): string {
    if (!timestamp) return "";
    try {
      return new Date(timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    } catch {
      return "";
    }
  }

  private formatUptime(seconds: number): string {
    if (seconds < 60) return `${Math.round(seconds)}s`;
    if (seconds < 3600) return `${Math.round(seconds / 60)}m`;
    return `${Math.round(seconds / 3600)}h ${Math.round((seconds % 3600) / 60)}m`;
  }

  private formatBytes(bytes: number): string {
    if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
    return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  }

  private switchView(view: ViewMode) {
    this.currentView = view;
    if (view === "dashboard") void this.loadDashboard();
    if (view === "models") void this.loadModels();
    if (view === "security") void this.loadSecurity();
    if (view === "sessions") void this.loadSessions();
  }

  private selectModel(model: string) {
    this.selectedModel = model;
    this.client?.selectModel(model);
  }

  private renderMarkdown(text: string): string {
    return text
      .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
      .replace(/\*(.+?)\*/g, "<em>$1</em>")
      .replace(/`([^`]+)`/g, "<code>$1</code>")
      .replace(/```([\s\S]*?)```/g, "<pre><code>$1</code></pre>")
      .replace(/\n/g, "<br>");
  }

  static styles = css`
    :host {
      display: flex;
      height: 100vh;
      width: 100vw;
      overflow: hidden;
      font-family: var(--font-sans);
      color: var(--text-primary);
      background: var(--bg-primary);
    }

    /* Sidebar */
    .sidebar {
      width: 260px;
      min-width: 260px;
      background: var(--bg-secondary);
      border-right: 1px solid var(--border-primary);
      display: flex;
      flex-direction: column;
      transition: margin-left var(--transition-normal);
    }
    .sidebar.collapsed { margin-left: -260px; }

    .sidebar-header {
      padding: 16px 20px;
      border-bottom: 1px solid var(--border-primary);
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .sidebar-header h1 {
      font-size: 18px;
      font-weight: 700;
      color: var(--text-accent);
      letter-spacing: -0.02em;
    }
    .sidebar-header .logo {
      width: 28px;
      height: 28px;
      background: var(--accent-primary);
      border-radius: var(--radius-sm);
      display: flex;
      align-items: center;
      justify-content: center;
      font-weight: 700;
      color: white;
      font-size: 14px;
    }

    .sidebar-nav {
      flex: 1;
      padding: 12px;
      display: flex;
      flex-direction: column;
      gap: 4px;
      overflow-y: auto;
    }

    .nav-item {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 10px 12px;
      border-radius: var(--radius-md);
      cursor: pointer;
      color: var(--text-secondary);
      font-size: 13px;
      font-weight: 500;
      border: none;
      background: none;
      width: 100%;
      text-align: left;
      transition: all var(--transition-fast);
    }
    .nav-item:hover { background: var(--bg-hover); color: var(--text-primary); }
    .nav-item.active { background: var(--accent-bg); color: var(--text-accent); }
    .nav-icon { font-size: 16px; width: 20px; text-align: center; }
    .nav-badge {
      margin-left: auto;
      background: var(--accent-primary);
      color: white;
      font-size: 10px;
      padding: 2px 6px;
      border-radius: 10px;
      font-weight: 600;
    }
    .nav-badge.warn { background: var(--warning, #f59e0b); }
    .nav-badge.success { background: var(--success); }

    .sidebar-footer {
      padding: 12px;
      border-top: 1px solid var(--border-primary);
    }
    .connection-status {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 8px 12px;
      border-radius: var(--radius-md);
      font-size: 12px;
      color: var(--text-muted);
    }
    .status-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--error); }
    .status-dot.connected { background: var(--success); }
    .ollama-status {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 4px 12px;
      font-size: 11px;
      color: var(--text-muted);
    }

    /* Main content */
    .main {
      flex: 1;
      display: flex;
      flex-direction: column;
      min-width: 0;
    }

    .topbar {
      height: 52px;
      border-bottom: 1px solid var(--border-primary);
      display: flex;
      align-items: center;
      padding: 0 16px;
      gap: 12px;
      background: var(--bg-secondary);
    }
    .topbar-btn {
      background: none;
      border: none;
      color: var(--text-secondary);
      cursor: pointer;
      padding: 6px 8px;
      border-radius: var(--radius-sm);
      font-size: 16px;
      transition: all var(--transition-fast);
    }
    .topbar-btn:hover { background: var(--bg-hover); color: var(--text-primary); }
    .topbar-title { font-size: 14px; font-weight: 600; flex: 1; }

    .model-selector {
      display: flex;
      align-items: center;
      gap: 6px;
      font-size: 12px;
      color: var(--text-muted);
    }
    .model-selector select {
      background: var(--bg-tertiary);
      border: 1px solid var(--border-primary);
      color: var(--text-primary);
      padding: 4px 8px;
      border-radius: var(--radius-sm);
      font-size: 12px;
      font-family: var(--font-mono);
      cursor: pointer;
    }

    /* Chat view */
    .chat-container { flex: 1; display: flex; flex-direction: column; overflow: hidden; }
    .chat-messages {
      flex: 1;
      overflow-y: auto;
      padding: 20px;
      display: flex;
      flex-direction: column;
      gap: 16px;
    }

    .message {
      display: flex;
      gap: 12px;
      max-width: 800px;
      width: 100%;
      margin: 0 auto;
      animation: fadeIn 0.2s ease;
    }
    .message-avatar {
      width: 32px;
      height: 32px;
      border-radius: var(--radius-sm);
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 14px;
      font-weight: 600;
      flex-shrink: 0;
    }
    .message-avatar.user { background: var(--accent-primary); color: white; }
    .message-avatar.assistant {
      background: var(--bg-tertiary);
      color: var(--text-accent);
      border: 1px solid var(--border-primary);
    }
    .message-avatar.system {
      background: var(--bg-tertiary);
      color: var(--text-muted);
      font-size: 12px;
    }

    .message-body { flex: 1; min-width: 0; }
    .message-header {
      display: flex;
      align-items: center;
      gap: 8px;
      margin-bottom: 4px;
    }
    .message-sender { font-size: 13px; font-weight: 600; }
    .message-time { font-size: 11px; color: var(--text-muted); }
    .message-model {
      font-size: 10px;
      color: var(--text-muted);
      background: var(--bg-tertiary);
      padding: 1px 6px;
      border-radius: 4px;
      font-family: var(--font-mono);
    }

    .message-content {
      font-size: 14px;
      line-height: 1.7;
      color: var(--text-primary);
      white-space: pre-wrap;
      word-break: break-word;
    }
    .message.system .message-content {
      color: var(--text-muted);
      font-size: 12px;
      font-style: italic;
    }
    .message-content code {
      background: var(--bg-tertiary);
      padding: 2px 6px;
      border-radius: 4px;
      font-family: var(--font-mono);
      font-size: 13px;
    }
    .message-content pre {
      background: var(--bg-tertiary);
      padding: 12px;
      border-radius: var(--radius-md);
      overflow-x: auto;
      margin: 8px 0;
    }
    .message-content pre code {
      background: none;
      padding: 0;
    }

    .pending-indicator { display: flex; gap: 4px; padding: 8px 0; }
    .pending-dot {
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: var(--text-muted);
      animation: pulse 1.4s infinite;
    }
    .pending-dot:nth-child(2) { animation-delay: 0.2s; }
    .pending-dot:nth-child(3) { animation-delay: 0.4s; }

    .chat-input-container { padding: 16px 20px 20px; background: var(--bg-primary); }
    .chat-input-wrapper {
      max-width: 800px;
      margin: 0 auto;
      display: flex;
      gap: 8px;
      background: var(--bg-input);
      border: 1px solid var(--border-primary);
      border-radius: var(--radius-lg);
      padding: 8px 12px;
      transition: border-color var(--transition-fast);
    }
    .chat-input-wrapper:focus-within {
      border-color: var(--border-focus);
      box-shadow: 0 0 0 3px var(--accent-bg);
    }
    .chat-input {
      flex: 1;
      background: none;
      border: none;
      color: var(--text-primary);
      font-family: var(--font-sans);
      font-size: 14px;
      line-height: 1.5;
      resize: none;
      outline: none;
      min-height: 24px;
      max-height: 120px;
    }
    .chat-input::placeholder { color: var(--text-muted); }

    .send-btn {
      align-self: flex-end;
      background: var(--accent-primary);
      color: white;
      border: none;
      border-radius: var(--radius-sm);
      padding: 6px 14px;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
      transition: all var(--transition-fast);
    }
    .send-btn:hover { background: var(--accent-hover); }
    .send-btn:disabled { opacity: 0.5; cursor: not-allowed; }

    /* Welcome screen */
    .welcome {
      flex: 1;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 16px;
      padding: 40px;
      text-align: center;
    }
    .welcome h2 { font-size: 28px; font-weight: 700; color: var(--text-primary); }
    .welcome p { color: var(--text-secondary); max-width: 500px; line-height: 1.7; }
    .welcome-logo {
      width: 64px;
      height: 64px;
      background: var(--accent-primary);
      border-radius: var(--radius-lg);
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 28px;
      font-weight: 700;
      color: white;
      margin-bottom: 8px;
    }
    .feature-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
      gap: 12px;
      max-width: 700px;
      width: 100%;
      margin-top: 16px;
    }
    .feature-card {
      background: var(--bg-secondary);
      border: 1px solid var(--border-primary);
      border-radius: var(--radius-md);
      padding: 16px;
      text-align: left;
    }
    .feature-card h3 { font-size: 13px; font-weight: 600; margin-bottom: 4px; }
    .feature-card p { font-size: 12px; color: var(--text-muted); line-height: 1.5; }

    /* Panel view (shared by dashboard, models, sessions, security, settings) */
    .panel-view {
      flex: 1;
      padding: 24px;
      overflow-y: auto;
    }
    .panel-view h2 {
      font-size: 20px;
      font-weight: 700;
      margin-bottom: 20px;
    }
    .panel-subtitle {
      font-size: 13px;
      color: var(--text-muted);
      margin-bottom: 20px;
      margin-top: -16px;
    }
    .card-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
      gap: 16px;
      max-width: 1000px;
    }
    .card {
      background: var(--bg-secondary);
      border: 1px solid var(--border-primary);
      border-radius: var(--radius-md);
      padding: 20px;
    }
    .card h3 {
      font-size: 12px;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--text-muted);
      margin-bottom: 8px;
    }
    .card .value {
      font-size: 24px;
      font-weight: 700;
      font-family: var(--font-mono);
    }
    .card .detail {
      font-size: 12px;
      color: var(--text-muted);
      margin-top: 4px;
    }

    /* Table */
    .data-table {
      width: 100%;
      max-width: 1000px;
      border-collapse: collapse;
      font-size: 13px;
    }
    .data-table th {
      text-align: left;
      padding: 10px 12px;
      border-bottom: 2px solid var(--border-primary);
      font-weight: 600;
      color: var(--text-muted);
      text-transform: uppercase;
      font-size: 11px;
      letter-spacing: 0.05em;
    }
    .data-table td {
      padding: 10px 12px;
      border-bottom: 1px solid var(--border-primary);
      color: var(--text-primary);
    }
    .data-table tr:hover td {
      background: var(--bg-hover);
    }

    /* Settings */
    .settings-section {
      background: var(--bg-secondary);
      border: 1px solid var(--border-primary);
      border-radius: var(--radius-md);
      padding: 20px;
      margin-bottom: 16px;
      max-width: 600px;
    }
    .settings-section h3 { font-size: 14px; font-weight: 600; margin-bottom: 12px; }
    .setting-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 10px 0;
      border-bottom: 1px solid var(--border-primary);
    }
    .setting-row:last-child { border-bottom: none; }
    .setting-label { font-size: 13px; color: var(--text-secondary); }
    .setting-value { font-size: 13px; font-family: var(--font-mono); color: var(--text-primary); }

    /* Badges */
    .badge {
      display: inline-block;
      padding: 2px 8px;
      border-radius: 4px;
      font-size: 11px;
      font-weight: 600;
      text-transform: uppercase;
    }
    .badge.critical { background: #dc262620; color: #dc2626; }
    .badge.high { background: #ea580c20; color: #ea580c; }
    .badge.medium { background: #d9770620; color: #d97706; }
    .badge.low { background: #2563eb20; color: #2563eb; }
    .badge.info { background: #6b728020; color: #6b7280; }
    .badge.success { background: #16a34a20; color: #16a34a; }
    .badge.connected { background: #16a34a20; color: #16a34a; }
    .badge.disconnected { background: #dc262620; color: #dc2626; }

    /* Model card */
    .model-card {
      background: var(--bg-secondary);
      border: 1px solid var(--border-primary);
      border-radius: var(--radius-md);
      padding: 16px;
      cursor: pointer;
      transition: all var(--transition-fast);
    }
    .model-card:hover { border-color: var(--accent-primary); }
    .model-card.selected {
      border-color: var(--accent-primary);
      box-shadow: 0 0 0 2px var(--accent-bg);
    }
    .model-card .model-name {
      font-size: 14px;
      font-weight: 600;
      font-family: var(--font-mono);
      margin-bottom: 6px;
    }
    .model-card .model-meta {
      display: flex;
      gap: 12px;
      font-size: 12px;
      color: var(--text-muted);
    }

    /* Architecture diagram */
    .arch-diagram {
      background: var(--bg-secondary);
      border: 1px solid var(--border-primary);
      border-radius: var(--radius-md);
      padding: 24px;
      max-width: 800px;
      margin-top: 20px;
    }
    .arch-diagram h3 { font-size: 14px; font-weight: 600; margin-bottom: 16px; }
    .arch-flow {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
      font-size: 13px;
    }
    .arch-box {
      background: var(--bg-tertiary);
      border: 1px solid var(--border-primary);
      border-radius: var(--radius-sm);
      padding: 8px 14px;
      font-family: var(--font-mono);
      font-size: 12px;
    }
    .arch-box.active { border-color: var(--accent-primary); color: var(--text-accent); }
    .arch-arrow { color: var(--text-muted); font-size: 16px; }

    /* Empty state */
    .empty-state {
      text-align: center;
      padding: 40px;
      color: var(--text-muted);
    }
    .empty-state p { font-size: 14px; margin-bottom: 8px; }
    .empty-state .hint { font-size: 12px; }
    .empty-state code {
      background: var(--bg-tertiary);
      padding: 2px 6px;
      border-radius: 4px;
      font-family: var(--font-mono);
      font-size: 12px;
    }

    /* Responsive */
    @media (max-width: 768px) {
      .sidebar {
        position: fixed;
        left: 0;
        top: 0;
        bottom: 0;
        z-index: 100;
        box-shadow: var(--shadow-lg);
      }
      .sidebar.collapsed { margin-left: -260px; }
    }

    @keyframes fadeIn {
      from { opacity: 0; transform: translateY(4px); }
      to { opacity: 1; transform: translateY(0); }
    }
    @keyframes pulse {
      0%, 80%, 100% { opacity: 0.3; transform: scale(0.8); }
      40% { opacity: 1; transform: scale(1); }
    }
  `;

  private renderMessages() {
    if (this.messages.length === 0) {
      return html`
        <div class="welcome">
          <div class="welcome-logo">B</div>
          <h2>Welcome to OpenBFD</h2>
          <p>Your secure, private AI assistant gateway. All inference runs locally via Ollama - zero data leaves your machine.</p>
          <div class="feature-grid">
            <div class="feature-card">
              <h3>Local AI Models</h3>
              <p>Powered by Ollama. Pull any model and chat locally with zero API keys needed.</p>
            </div>
            <div class="feature-card">
              <h3>Secure by Default</h3>
              <p>Loopback binding, rate limiting, CSP headers, timing-safe auth.</p>
            </div>
            <div class="feature-card">
              <h3>Real-time Streaming</h3>
              <p>Token-by-token streaming responses via WebSocket for instant feedback.</p>
            </div>
            <div class="feature-card">
              <h3>Full Observability</h3>
              <p>Dashboard, security audit, session monitoring, and model management.</p>
            </div>
          </div>
        </div>
      `;
    }

    return html`
      <div class="chat-messages">
        ${this.messages.map(
          (msg) => html`
            <div class="message ${msg.role}">
              <div class="message-avatar ${msg.role}">
                ${msg.role === "user" ? "U" : msg.role === "assistant" ? "B" : "i"}
              </div>
              <div class="message-body">
                <div class="message-header">
                  <span class="message-sender">
                    ${msg.role === "user" ? "You" : msg.role === "assistant" ? "OpenBFD" : "System"}
                  </span>
                  <span class="message-time">${this.formatTime(msg.timestamp)}</span>
                  ${msg.model ? html`<span class="message-model">${msg.model}</span>` : ""}
                </div>
                ${msg.pending && !msg.streaming
                  ? html`
                      <div class="pending-indicator">
                        <div class="pending-dot"></div>
                        <div class="pending-dot"></div>
                        <div class="pending-dot"></div>
                      </div>
                    `
                  : html`<div class="message-content">${msg.content}</div>`}
              </div>
            </div>
          `,
        )}
      </div>
    `;
  }

  private renderDashboard() {
    const gw = (this.systemOverview["gateway"] ?? {}) as Record<string, unknown>;
    const mdl = (this.systemOverview["model"] ?? {}) as Record<string, unknown>;
    const sec = (this.systemOverview["security"] ?? {}) as Record<string, unknown>;
    const sess = (this.systemOverview["sessions"] ?? {}) as Record<string, unknown>;
    const sys = (this.systemOverview["system"] ?? {}) as Record<string, unknown>;
    const models = (mdl["availableModels"] ?? []) as Array<Record<string, unknown>>;

    return html`
      <div class="panel-view">
        <h2>System Dashboard</h2>
        <p class="panel-subtitle">Comprehensive overview of all gateway subsystems</p>

        <div class="card-grid">
          <div class="card">
            <h3>Gateway</h3>
            <div class="value" style="color: var(--success)">Online</div>
            <div class="detail">${gw["bind"] ?? "?"}:${gw["port"] ?? "?"}</div>
          </div>
          <div class="card">
            <h3>Uptime</h3>
            <div class="value">${gw["uptime"] ? this.formatUptime(gw["uptime"] as number) : "-"}</div>
            <div class="detail">Started ${gw["startedAt"] ? new Date(gw["startedAt"] as string).toLocaleTimeString() : "-"}</div>
          </div>
          <div class="card">
            <h3>Connections</h3>
            <div class="value">${gw["connections"] ?? "-"} / ${gw["maxConnections"] ?? "-"}</div>
            <div class="detail">Rate limit: ${gw["rateLimitPerMinute"] ?? "-"}/min</div>
          </div>
          <div class="card">
            <h3>Ollama</h3>
            <div class="value" style="color: ${mdl["ollamaReachable"] ? "var(--success)" : "var(--error)"}">
              ${mdl["ollamaReachable"] ? "Connected" : "Offline"}
            </div>
            <div class="detail">${models.length} model(s) available</div>
          </div>
          <div class="card">
            <h3>Security</h3>
            <div class="value" style="color: ${sec["auditPassed"] ? "var(--success)" : "var(--error)"}">
              ${sec["auditPassed"] ? "Passed" : "Issues"}
            </div>
            <div class="detail">${sec["auditIssues"] ?? 0} findings, ${sec["criticalIssues"] ?? 0} critical</div>
          </div>
          <div class="card">
            <h3>Memory</h3>
            <div class="value">${sys["memoryUsed"] ? this.formatBytes(sys["memoryUsed"] as number) : "-"}</div>
            <div class="detail">Node ${sys["nodeVersion"] ?? "-"} on ${sys["platform"] ?? "-"}</div>
          </div>
          <div class="card">
            <h3>Active Model</h3>
            <div class="value" style="font-size: 16px; font-family: var(--font-mono);">${mdl["defaultModel"] ?? "none"}</div>
            <div class="detail">Provider: ${mdl["provider"] ?? "-"}</div>
          </div>
          <div class="card">
            <h3>Sessions</h3>
            <div class="value">${sess["active"] ?? "-"} / ${sess["max"] ?? "-"}</div>
            <div class="detail">Timeout: ${sess["timeoutMs"] ? Math.round((sess["timeoutMs"] as number) / 60000) + "m" : "-"}</div>
          </div>
        </div>

        <div class="arch-diagram">
          <h3>Data Flow Architecture</h3>
          <div class="arch-flow">
            <div class="arch-box active">Browser</div>
            <div class="arch-arrow">&rarr;</div>
            <div class="arch-box active">WebSocket</div>
            <div class="arch-arrow">&rarr;</div>
            <div class="arch-box active">Gateway</div>
            <div class="arch-arrow">&rarr;</div>
            <div class="arch-box ${mdl["ollamaReachable"] ? "active" : ""}">Ollama</div>
            <div class="arch-arrow">&rarr;</div>
            <div class="arch-box ${mdl["ollamaReachable"] ? "active" : ""}">Local Model</div>
          </div>
          <div style="margin-top: 12px; font-size: 12px; color: var(--text-muted);">
            All data stays on your machine. No external API calls.
            ${!mdl["ollamaReachable"] ? " Install Ollama to enable local AI inference." : ""}
          </div>
        </div>
      </div>
    `;
  }

  private renderModels() {
    return html`
      <div class="panel-view">
        <h2>Local Models</h2>
        <p class="panel-subtitle">
          Ollama Status:
          <span class="badge ${this.ollamaConnected ? "connected" : "disconnected"}">
            ${this.ollamaConnected ? "Connected" : "Disconnected"}
          </span>
        </p>

        ${this.ollamaModels.length === 0
          ? html`
              <div class="empty-state">
                <p>${this.ollamaConnected ? "No models pulled yet." : "Ollama is not running."}</p>
                <p class="hint">
                  Install Ollama from <a href="https://ollama.com" target="_blank" style="color: var(--text-accent)">ollama.com</a>,
                  then pull a model:
                </p>
                <p class="hint"><code>ollama pull llama3.2:1b</code></p>
                <p class="hint" style="margin-top: 8px;">Recommended small models for local use:</p>
                <p class="hint"><code>llama3.2:1b</code> (1.3GB) &middot; <code>llama3.2:3b</code> (2.0GB) &middot; <code>phi3:mini</code> (2.3GB) &middot; <code>gemma2:2b</code> (1.6GB)</p>
              </div>
            `
          : html`
              <div class="card-grid">
                ${this.ollamaModels.map(
                  (m) => html`
                    <div
                      class="model-card ${this.selectedModel === m.name ? "selected" : ""}"
                      @click=${() => this.selectModel(m.name)}
                    >
                      <div class="model-name">${m.name}</div>
                      <div class="model-meta">
                        <span>${m.sizeFormatted}</span>
                        <span>${m.family}</span>
                        <span>${m.parameterSize}</span>
                      </div>
                      <div class="model-meta" style="margin-top: 4px;">
                        <span>Quantization: ${m.quantization}</span>
                        <span>Format: ${m.format}</span>
                      </div>
                    </div>
                  `,
                )}
              </div>
            `}
      </div>
    `;
  }

  private renderSessions() {
    return html`
      <div class="panel-view">
        <h2>Active Sessions</h2>
        <p class="panel-subtitle">${this.activeSessions.length} session(s) connected</p>

        ${this.activeSessions.length === 0
          ? html`<div class="empty-state"><p>No active sessions.</p></div>`
          : html`
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Session ID</th>
                    <th>Client IP</th>
                    <th>Auth</th>
                    <th>Messages</th>
                    <th>Model</th>
                    <th>Last Active</th>
                  </tr>
                </thead>
                <tbody>
                  ${this.activeSessions.map(
                    (s) => html`
                      <tr>
                        <td style="font-family: var(--font-mono); font-size: 11px;">${s.id.slice(0, 8)}...</td>
                        <td>${s.clientIp}</td>
                        <td>
                          <span class="badge ${s.authenticated ? "success" : "disconnected"}">
                            ${s.authenticated ? "Yes" : "No"}
                          </span>
                        </td>
                        <td>${s.messageCount}</td>
                        <td style="font-family: var(--font-mono); font-size: 12px;">${s.selectedModel ?? "default"}</td>
                        <td>${this.formatTime(s.lastActivity)}</td>
                      </tr>
                    `,
                  )}
                </tbody>
              </table>
            `}
      </div>
    `;
  }

  private renderSecurity() {
    return html`
      <div class="panel-view">
        <h2>Security Audit</h2>
        <p class="panel-subtitle">
          Last audit: ${this.auditTimestamp ? new Date(this.auditTimestamp).toLocaleString() : "Never"}
          &middot;
          Status: <span class="badge ${this.auditPassed ? "success" : "critical"}">${this.auditPassed ? "Passed" : "Issues Found"}</span>
        </p>

        ${this.auditIssues.length === 0
          ? html`<div class="empty-state"><p>No security issues found.</p></div>`
          : html`
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Severity</th>
                    <th>Category</th>
                    <th>Issue</th>
                    <th>Remediation</th>
                  </tr>
                </thead>
                <tbody>
                  ${this.auditIssues.map(
                    (issue) => html`
                      <tr>
                        <td><span class="badge ${issue.severity}">${issue.severity}</span></td>
                        <td>${issue.category}</td>
                        <td>${issue.message}</td>
                        <td style="font-size: 12px; color: var(--text-muted);">${issue.remediation}</td>
                      </tr>
                    `,
                  )}
                </tbody>
              </table>
            `}
      </div>
    `;
  }

  private renderSettings() {
    return html`
      <div class="panel-view">
        <h2>Settings</h2>
        <div class="settings-section">
          <h3>Appearance</h3>
          <div class="setting-row">
            <span class="setting-label">Theme</span>
            <button class="topbar-btn" @click=${this.toggleTheme}>
              ${this.theme === "dark" ? "Dark" : "Light"}
            </button>
          </div>
        </div>
        <div class="settings-section">
          <h3>Model</h3>
          <div class="setting-row">
            <span class="setting-label">Provider</span>
            <span class="setting-value">ollama (local)</span>
          </div>
          <div class="setting-row">
            <span class="setting-label">Selected Model</span>
            <span class="setting-value">${this.selectedModel || this.defaultModel || "none"}</span>
          </div>
          <div class="setting-row">
            <span class="setting-label">Ollama Status</span>
            <span class="badge ${this.ollamaConnected ? "connected" : "disconnected"}">
              ${this.ollamaConnected ? "Connected" : "Disconnected"}
            </span>
          </div>
        </div>
        <div class="settings-section">
          <h3>Connection</h3>
          <div class="setting-row">
            <span class="setting-label">WebSocket</span>
            <span class="setting-value">${this.connected ? "Connected" : "Disconnected"}</span>
          </div>
          <div class="setting-row">
            <span class="setting-label">Authentication</span>
            <span class="setting-value">${this.authenticated ? "Authenticated" : "Not authenticated"}</span>
          </div>
          <div class="setting-row">
            <span class="setting-label">Session ID</span>
            <span class="setting-value" style="font-size: 11px;">${this.sessionId ?? "-"}</span>
          </div>
        </div>
        <div class="settings-section">
          <h3>About</h3>
          <div class="setting-row">
            <span class="setting-label">Version</span>
            <span class="setting-value">1.0.0</span>
          </div>
          <div class="setting-row">
            <span class="setting-label">License</span>
            <span class="setting-value">MIT</span>
          </div>
          <div class="setting-row">
            <span class="setting-label">Based on</span>
            <span class="setting-value">OpenClaw patterns</span>
          </div>
        </div>
      </div>
    `;
  }

  private getViewTitle(): string {
    switch (this.currentView) {
      case "chat": return "Chat";
      case "dashboard": return "System Dashboard";
      case "models": return "Local Models";
      case "sessions": return "Sessions";
      case "security": return "Security Audit";
      case "settings": return "Settings";
    }
  }

  render() {
    return html`
      <aside class="sidebar ${this.sidebarOpen ? "" : "collapsed"}">
        <div class="sidebar-header">
          <div class="logo">B</div>
          <h1>OpenBFD</h1>
        </div>
        <nav class="sidebar-nav">
          <button class="nav-item ${this.currentView === "chat" ? "active" : ""}" @click=${() => this.switchView("chat")}>
            <span class="nav-icon">&#x1F4AC;</span> Chat
          </button>
          <button class="nav-item ${this.currentView === "dashboard" ? "active" : ""}" @click=${() => this.switchView("dashboard")}>
            <span class="nav-icon">&#x1F4CA;</span> Dashboard
          </button>
          <button class="nav-item ${this.currentView === "models" ? "active" : ""}" @click=${() => this.switchView("models")}>
            <span class="nav-icon">&#x1F916;</span> Models
            ${this.ollamaModels.length > 0
              ? html`<span class="nav-badge success">${this.ollamaModels.length}</span>`
              : ""}
          </button>
          <button class="nav-item ${this.currentView === "sessions" ? "active" : ""}" @click=${() => this.switchView("sessions")}>
            <span class="nav-icon">&#x1F465;</span> Sessions
          </button>
          <button class="nav-item ${this.currentView === "security" ? "active" : ""}" @click=${() => this.switchView("security")}>
            <span class="nav-icon">&#x1F6E1;</span> Security
          </button>
          <button class="nav-item ${this.currentView === "settings" ? "active" : ""}" @click=${() => this.switchView("settings")}>
            <span class="nav-icon">&#x2699;</span> Settings
          </button>
        </nav>
        <div class="sidebar-footer">
          <div class="connection-status">
            <div class="status-dot ${this.connected ? "connected" : ""}"></div>
            <span>${this.connected ? "Connected" : this.connectionError || "Disconnected"}</span>
          </div>
          <div class="ollama-status">
            <div class="status-dot ${this.ollamaConnected ? "connected" : ""}"></div>
            <span>Ollama: ${this.ollamaConnected ? this.ollamaModels.length + " model(s)" : "offline"}</span>
          </div>
        </div>
      </aside>

      <main class="main">
        <header class="topbar">
          <button class="topbar-btn" @click=${() => (this.sidebarOpen = !this.sidebarOpen)} title="Toggle sidebar">
            &#9776;
          </button>
          <span class="topbar-title">${this.getViewTitle()}</span>
          ${this.currentView === "chat" && this.ollamaModels.length > 0
            ? html`
                <div class="model-selector">
                  <span>Model:</span>
                  <select @change=${(e: Event) => this.selectModel((e.target as HTMLSelectElement).value)}>
                    ${this.ollamaModels.map(
                      (m) => html`<option value=${m.name} ?selected=${m.name === this.selectedModel}>${m.name}</option>`,
                    )}
                  </select>
                </div>
              `
            : ""}
          <button class="topbar-btn" @click=${this.toggleTheme} title="Toggle theme">
            ${this.theme === "dark" ? "&#9728;" : "&#9790;"}
          </button>
        </header>

        ${this.currentView === "chat"
          ? html`
              <div class="chat-container">
                ${this.renderMessages()}
                <div class="chat-input-container">
                  <div class="chat-input-wrapper">
                    <textarea
                      class="chat-input"
                      placeholder="${this.ollamaConnected ? "Chat with " + (this.selectedModel || this.defaultModel) + "..." : "Type a message (demo mode)..."}"
                      .value=${this.inputValue}
                      @input=${(e: Event) => (this.inputValue = (e.target as HTMLTextAreaElement).value)}
                      @keydown=${this.handleKeyDown}
                      rows="1"
                    ></textarea>
                    <button
                      class="send-btn"
                      @click=${this.sendMessage}
                      ?disabled=${!this.inputValue.trim() || !this.connected}
                    >
                      Send
                    </button>
                  </div>
                </div>
              </div>
            `
          : this.currentView === "dashboard"
            ? this.renderDashboard()
            : this.currentView === "models"
              ? this.renderModels()
              : this.currentView === "sessions"
                ? this.renderSessions()
                : this.currentView === "security"
                  ? this.renderSecurity()
                  : this.renderSettings()}
      </main>
    `;
  }
}
