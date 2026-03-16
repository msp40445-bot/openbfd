/**
 * OpenBFD App Shell - Main application component.
 * Modern chat interface with sidebar, settings, and status indicators.
 */

import { LitElement, html, css } from "lit";
import { customElement, state } from "lit/decorators.js";
import { WsClient } from "../utils/ws-client.js";

interface ChatMessage {
  role: "user" | "assistant" | "system";
  content: string;
  timestamp: string;
  pending?: boolean;
}

type ViewMode = "chat" | "settings" | "status";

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
  @state() private gatewayStatus: Record<string, unknown> = {};
  @state() private connectionError = "";

  private client: WsClient | null = null;

  connectedCallback() {
    super.connectedCallback();
    // Load theme preference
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
      },
      onDisconnect: () => {
        this.connected = false;
        this.authenticated = false;
      },
      onError: (error) => {
        this.connectionError = error;
      },
    });

    this.client.on("chat.response", (msg) => {
      const payload = msg.payload as { content?: string; timestamp?: string; model?: string };
      // Remove pending message
      this.messages = this.messages.filter((m) => !m.pending);
      this.messages = [
        ...this.messages,
        {
          role: "assistant",
          content: payload?.content ?? "",
          timestamp: payload?.timestamp ?? new Date().toISOString(),
        },
      ];
      this.scrollToBottom();
    });

    this.client.on("health", (msg) => {
      this.gatewayStatus = (msg.payload ?? {}) as Record<string, unknown>;
    });

    this.client.connect();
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

    // Add user message
    this.messages = [
      ...this.messages,
      { role: "user", content, timestamp: new Date().toISOString() },
    ];

    // Add pending indicator
    this.messages = [
      ...this.messages,
      { role: "assistant", content: "", timestamp: "", pending: true },
    ];

    this.scrollToBottom();

    try {
      await this.client.chat(content);
    } catch {
      this.messages = this.messages.filter((m) => !m.pending);
      this.addSystemMessage("Failed to get response. Please try again.");
    }
  }

  private handleKeyDown(e: KeyboardEvent) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      this.sendMessage();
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

  private requestStatus() {
    this.client?.send({ type: "health" });
    this.currentView = "status";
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
    .sidebar.collapsed {
      margin-left: -260px;
    }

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
    .nav-item:hover {
      background: var(--bg-hover);
      color: var(--text-primary);
    }
    .nav-item.active {
      background: var(--accent-bg);
      color: var(--text-accent);
    }
    .nav-icon {
      font-size: 16px;
      width: 20px;
      text-align: center;
    }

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
    .status-dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: var(--error);
    }
    .status-dot.connected {
      background: var(--success);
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
    .topbar-btn:hover {
      background: var(--bg-hover);
      color: var(--text-primary);
    }

    .topbar-title {
      font-size: 14px;
      font-weight: 600;
      flex: 1;
    }

    /* Chat view */
    .chat-container {
      flex: 1;
      display: flex;
      flex-direction: column;
      overflow: hidden;
    }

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
    .message-avatar.user {
      background: var(--accent-primary);
      color: white;
    }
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

    .message-body {
      flex: 1;
      min-width: 0;
    }

    .message-header {
      display: flex;
      align-items: center;
      gap: 8px;
      margin-bottom: 4px;
    }
    .message-sender {
      font-size: 13px;
      font-weight: 600;
    }
    .message-time {
      font-size: 11px;
      color: var(--text-muted);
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

    .pending-indicator {
      display: flex;
      gap: 4px;
      padding: 8px 0;
    }
    .pending-dot {
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: var(--text-muted);
      animation: pulse 1.4s infinite;
    }
    .pending-dot:nth-child(2) { animation-delay: 0.2s; }
    .pending-dot:nth-child(3) { animation-delay: 0.4s; }

    /* Chat input */
    .chat-input-container {
      padding: 16px 20px 20px;
      background: var(--bg-primary);
    }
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
    .chat-input::placeholder {
      color: var(--text-muted);
    }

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
    .send-btn:hover {
      background: var(--accent-hover);
    }
    .send-btn:disabled {
      opacity: 0.5;
      cursor: not-allowed;
    }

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
    .welcome h2 {
      font-size: 28px;
      font-weight: 700;
      color: var(--text-primary);
    }
    .welcome p {
      color: var(--text-secondary);
      max-width: 500px;
      line-height: 1.7;
    }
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
    .feature-card h3 {
      font-size: 13px;
      font-weight: 600;
      margin-bottom: 4px;
    }
    .feature-card p {
      font-size: 12px;
      color: var(--text-muted);
      line-height: 1.5;
    }

    /* Status view */
    .status-view {
      flex: 1;
      padding: 24px;
      overflow-y: auto;
    }
    .status-view h2 {
      font-size: 20px;
      font-weight: 700;
      margin-bottom: 20px;
    }
    .status-cards {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
      gap: 16px;
      max-width: 900px;
    }
    .status-card {
      background: var(--bg-secondary);
      border: 1px solid var(--border-primary);
      border-radius: var(--radius-md);
      padding: 20px;
    }
    .status-card h3 {
      font-size: 12px;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--text-muted);
      margin-bottom: 8px;
    }
    .status-card .value {
      font-size: 24px;
      font-weight: 700;
      font-family: var(--font-mono);
    }

    /* Settings view */
    .settings-view {
      flex: 1;
      padding: 24px;
      overflow-y: auto;
    }
    .settings-view h2 {
      font-size: 20px;
      font-weight: 700;
      margin-bottom: 20px;
    }
    .settings-section {
      background: var(--bg-secondary);
      border: 1px solid var(--border-primary);
      border-radius: var(--radius-md);
      padding: 20px;
      margin-bottom: 16px;
      max-width: 600px;
    }
    .settings-section h3 {
      font-size: 14px;
      font-weight: 600;
      margin-bottom: 12px;
    }
    .setting-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 10px 0;
      border-bottom: 1px solid var(--border-primary);
    }
    .setting-row:last-child {
      border-bottom: none;
    }
    .setting-label {
      font-size: 13px;
      color: var(--text-secondary);
    }
    .setting-value {
      font-size: 13px;
      font-family: var(--font-mono);
      color: var(--text-primary);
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
      .sidebar.collapsed {
        margin-left: -260px;
      }
    }
  `;

  private renderMessages() {
    if (this.messages.length === 0) {
      return html`
        <div class="welcome">
          <div class="welcome-logo">B</div>
          <h2>Welcome to OpenBFD</h2>
          <p>Your secure, private AI assistant. Everything runs locally with zero data leaving your machine.</p>
          <div class="feature-grid">
            <div class="feature-card">
              <h3>Secure by Default</h3>
              <p>Loopback binding, rate limiting, CSP headers, non-root Docker</p>
            </div>
            <div class="feature-card">
              <h3>Fully Isolated</h3>
              <p>Docker container with read-only filesystem and dropped capabilities</p>
            </div>
            <div class="feature-card">
              <h3>Multi-Provider</h3>
              <p>Works with OpenAI, Anthropic, and more. Bring your own API key</p>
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
                </div>
                ${msg.pending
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

  private renderStatusView() {
    return html`
      <div class="status-view">
        <h2>Gateway Status</h2>
        <div class="status-cards">
          <div class="status-card">
            <h3>Status</h3>
            <div class="value" style="color: var(--success)">${this.connected ? "Online" : "Offline"}</div>
          </div>
          <div class="status-card">
            <h3>Connections</h3>
            <div class="value">${this.gatewayStatus["connections"] ?? "-"}</div>
          </div>
          <div class="status-card">
            <h3>Uptime</h3>
            <div class="value">${this.gatewayStatus["uptime"] ? Math.round(this.gatewayStatus["uptime"] as number) + "s" : "-"}</div>
          </div>
          <div class="status-card">
            <h3>Memory</h3>
            <div class="value">${this.gatewayStatus["memory"] ? Math.round((this.gatewayStatus["memory"] as number) / 1024 / 1024) + "MB" : "-"}</div>
          </div>
          <div class="status-card">
            <h3>Session ID</h3>
            <div class="value" style="font-size: 12px;">${this.sessionId ?? "-"}</div>
          </div>
          <div class="status-card">
            <h3>Authentication</h3>
            <div class="value" style="color: ${this.authenticated ? "var(--success)" : "var(--error)"}">${this.authenticated ? "Yes" : "No"}</div>
          </div>
        </div>
      </div>
    `;
  }

  private renderSettingsView() {
    return html`
      <div class="settings-view">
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
          <h3>Security</h3>
          <div class="setting-row">
            <span class="setting-label">Connection</span>
            <span class="setting-value">${this.connected ? "Secure (loopback)" : "Disconnected"}</span>
          </div>
          <div class="setting-row">
            <span class="setting-label">Authentication</span>
            <span class="setting-value">${this.authenticated ? "Authenticated" : "Not authenticated"}</span>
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
        </div>
      </div>
    `;
  }

  render() {
    return html`
      <aside class="sidebar ${this.sidebarOpen ? "" : "collapsed"}">
        <div class="sidebar-header">
          <div class="logo">B</div>
          <h1>OpenBFD</h1>
        </div>
        <nav class="sidebar-nav">
          <button
            class="nav-item ${this.currentView === "chat" ? "active" : ""}"
            @click=${() => (this.currentView = "chat")}
          >
            <span class="nav-icon">&#x1F4AC;</span>
            Chat
          </button>
          <button
            class="nav-item ${this.currentView === "status" ? "active" : ""}"
            @click=${() => this.requestStatus()}
          >
            <span class="nav-icon">&#x1F4CA;</span>
            Status
          </button>
          <button
            class="nav-item ${this.currentView === "settings" ? "active" : ""}"
            @click=${() => (this.currentView = "settings")}
          >
            <span class="nav-icon">&#x2699;</span>
            Settings
          </button>
        </nav>
        <div class="sidebar-footer">
          <div class="connection-status">
            <div class="status-dot ${this.connected ? "connected" : ""}"></div>
            <span>${this.connected ? "Connected" : this.connectionError || "Disconnected"}</span>
          </div>
        </div>
      </aside>

      <main class="main">
        <header class="topbar">
          <button class="topbar-btn" @click=${() => (this.sidebarOpen = !this.sidebarOpen)} title="Toggle sidebar">
            &#9776;
          </button>
          <span class="topbar-title">
            ${this.currentView === "chat"
              ? "Chat"
              : this.currentView === "status"
                ? "Gateway Status"
                : "Settings"}
          </span>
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
                      placeholder="Type a message..."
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
          : this.currentView === "status"
            ? this.renderStatusView()
            : this.renderSettingsView()}
      </main>
    `;
  }
}
