# OpenBFD - Secure AI Assistant Gateway

[![CI](https://github.com/msp40445-bot/openbfd/actions/workflows/ci.yml/badge.svg)](https://github.com/msp40445-bot/openbfd/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D22-green.svg)](https://nodejs.org/)
[![Docker](https://img.shields.io/badge/Docker-ready-blue.svg)](Dockerfile)

A clean, secure, isolated AI assistant gateway with a modern web frontend. Built from scratch with security-first principles.

> Everything runs locally. Zero data leaves your machine unless you explicitly connect an AI provider.

---

## Features

- **Secure by Default** - Binds to loopback (`127.0.0.1`) only. Auth required for non-local access.
- **Fully Isolated** - Docker container runs as non-root, read-only filesystem, dropped capabilities.
- **Modern Web UI** - Clean chat interface with dark/light themes, real-time WebSocket communication.
- **Multi-Provider AI** - Works with OpenAI, Anthropic, and more. Bring your own API key.
- **Security Audit** - Built-in startup audit checks for misconfigurations.
- **Rate Limiting** - Per-IP rate limiting with sliding window.
- **Zero Data Leaks** - No telemetry, no external calls except to your configured AI provider.

---

## Quick Start (Local Development)

### Prerequisites

- [Node.js](https://nodejs.org/) >= 22
- [npm](https://www.npmjs.com/) (comes with Node.js)
- [Docker](https://www.docker.com/) (optional, for containerized deployment)
- [Make](https://www.gnu.org/software/make/) (optional, for convenience commands)

### Copy-Paste Quick Start

Run these commands one at a time:

```bash
git clone https://github.com/msp40445-bot/openbfd.git
cd openbfd
make setup
make env
make dev
```

Then open [http://127.0.0.1:18789](http://127.0.0.1:18789) in your browser.

> **No `make`?** Use npm directly:
> ```bash
> npm install && cd frontend && npm install && cd ..
> cp .env.example .env
> npm run dev
> ```

### Step-by-Step Details

**1. Clone and install dependencies:**

```bash
git clone https://github.com/msp40445-bot/openbfd.git
cd openbfd
make setup
```

This installs both backend and frontend dependencies.

**2. Create your environment config:**

```bash
make env
```

This copies `.env.example` to `.env`. Optionally edit `.env` to add your AI provider API key:

```
OPENAI_API_KEY=sk-...
```

or

```
ANTHROPIC_API_KEY=sk-ant-...
```

> **Note:** The gateway works without an API key in **demo mode** — it echoes messages and responds to basic commands.

**3. Start the development server:**

```bash
make dev
```

This starts the backend with hot-reload. To also run the frontend dev server (Vite with HMR), open a second terminal:

```bash
make dev-frontend
```

Or start both at once:

```bash
make dev-all
```

**4. Open in your browser:**

| URL | Description |
|-----|-------------|
| [http://127.0.0.1:18789](http://127.0.0.1:18789) | Backend (serves built frontend) |
| [http://localhost:5173](http://localhost:5173) | Vite dev server (hot-reload) |
| [http://127.0.0.1:18789/healthz](http://127.0.0.1:18789/healthz) | Health check endpoint |
| `ws://127.0.0.1:18789/ws` | WebSocket endpoint |

---

## Development Workflow

### Available Make Commands

```bash
make help           # Show all available commands
make setup          # Install all dependencies
make dev            # Start backend dev server
make dev-frontend   # Start frontend dev server (Vite)
make dev-all        # Start both backend and frontend
make build          # Build both backend and frontend for production
make test           # Run test suite
make lint           # Run linter (oxlint)
make typecheck      # Run TypeScript type checker
make check          # Run all checks (lint + typecheck + test)
make clean          # Remove build artifacts
make docker-build   # Build Docker image
make docker-up      # Start with Docker Compose
make docker-down    # Stop Docker Compose
make docker-logs    # View Docker container logs
make security-audit # Run built-in security audit
make env            # Create .env from template
```

### npm Scripts

```bash
npm run dev             # Start backend with hot-reload
npm run build           # Build backend (tsup)
npm run start           # Start production server
npm run lint            # Lint with oxlint
npm run typecheck       # TypeScript type check
npm run test            # Run tests with vitest
npm run frontend:dev    # Start frontend dev server
npm run frontend:build  # Build frontend
npm run docker:build    # Build Docker image
npm run docker:run      # Start Docker Compose
npm run docker:stop     # Stop Docker Compose
npm run security:audit  # Run security audit
```

---

## Docker Deployment

> **Requires Docker Desktop to be installed and running.** On macOS, open Docker Desktop before running these commands.
> If you see `docker.sock: connect: no such file or directory`, it means Docker Desktop is not running — open it from your Applications folder first.

### Using Docker Compose (Recommended)

```bash
make docker-up
```

Or without Make:

```bash
docker compose up -d
```

View logs:

```bash
make docker-logs
```

Stop:

```bash
make docker-down
```

### Manual Docker Build

```bash
docker build -t openbfd:local .
docker run -p 18789:18789 --read-only --cap-drop ALL openbfd:local
```

### Docker Security Hardening

The Docker setup includes production-grade security:

| Feature | Setting |
|---------|---------|
| User | Non-root (`node`) |
| Filesystem | Read-only root |
| Capabilities | All dropped except `NET_BIND_SERVICE` |
| Privileges | `no-new-privileges` |
| Memory | Limited to 512MB |
| Health check | Every 30s on `/healthz` |
| Init system | `tini` via `--init` |
| Temp filesystem | `noexec,nosuid` tmpfs at `/tmp` |

---

## Configuration

All configuration is via environment variables. Copy `.env.example` to `.env`:

```bash
cp .env.example .env
```

### Gateway Settings

| Variable | Default | Description |
|----------|---------|-------------|
| `OPENBFD_BIND` | `127.0.0.1` | Network bind address (loopback = secure default) |
| `OPENBFD_PORT` | `18789` | Gateway port |
| `OPENBFD_AUTH_TOKEN` | _(none)_ | Auth token for gateway access |
| `OPENBFD_AUTH_PASSWORD` | _(none)_ | Auth password (alternative to token) |
| `OPENBFD_MAX_CONNECTIONS` | `100` | Max concurrent WebSocket connections |
| `OPENBFD_RATE_LIMIT` | `60` | Max requests per minute per IP |

### AI Provider Settings

| Variable | Default | Description |
|----------|---------|-------------|
| `OPENBFD_MODEL_PROVIDER` | `openai` | AI provider (`openai`, `anthropic`) |
| `OPENBFD_MODEL` | `gpt-4o` | Model identifier |
| `OPENAI_API_KEY` | _(none)_ | OpenAI API key |
| `ANTHROPIC_API_KEY` | _(none)_ | Anthropic API key |
| `OPENBFD_MAX_TOKENS` | `4096` | Max tokens per response |
| `OPENBFD_TEMPERATURE` | `0.7` | Generation temperature |

### Security Settings

| Variable | Default | Description |
|----------|---------|-------------|
| `OPENBFD_CSP_ENABLED` | `true` | Content Security Policy headers |
| `OPENBFD_CORS_ENABLED` | `true` | CORS with strict origin checking |
| `OPENBFD_CORS_ORIGINS` | _(empty)_ | Allowed CORS origins (comma-separated) |
| `OPENBFD_REQUEST_LOGGING` | `true` | Enable request logging |
| `OPENBFD_ENFORCE_LOOPBACK` | `true` | Block non-loopback when bound to loopback |

### Session Settings

| Variable | Default | Description |
|----------|---------|-------------|
| `OPENBFD_MAX_SESSIONS` | `50` | Max active sessions |
| `OPENBFD_SESSION_TIMEOUT_MS` | `1800000` | Session timeout (30 min) |
| `OPENBFD_SESSION_PERSIST` | `false` | Persist sessions to disk |
| `OPENBFD_SESSION_DIR` | `.openbfd/sessions` | Session storage directory |

---

## CI/CD

This project uses **GitHub Actions** for continuous integration. Every push and pull request triggers:

| Job | Description |
|-----|-------------|
| **Lint** | Code linting with [oxlint](https://oxc-project.github.io/docs/guide/usage/linter.html) |
| **Type Check** | TypeScript strict type checking |
| **Test** | Unit tests with [Vitest](https://vitest.dev/) |
| **Build Backend** | Backend compilation with [tsup](https://tsup.egoist.dev/) |
| **Build Frontend** | Frontend build with [Vite](https://vitejs.dev/) |
| **Docker Build** | Full Docker image build verification |
| **Security Audit** | npm dependency audit |

### Running CI Locally

You can run the same checks locally before pushing:

```bash
# Run all checks at once
make check

# Or individually:
make lint           # Linting
make typecheck      # Type checking
make test           # Tests
make build          # Build backend + frontend
make docker-build   # Docker build
make security-audit # Security audit
```

### CI Badge

The CI status badge at the top of this README shows the current build status. Click it to view the full workflow run details.

---

## Architecture

```
Browser (Frontend UI)
    |
    v
+---------------------------+
|    HTTP Server (Node.js)  |
|    - Static file serving  |
|    - Health endpoints     |
|    - Security headers     |
+---------------------------+
    |
    v
+---------------------------+
|   WebSocket Gateway       |
|   - Authentication        |
|   - Session management    |
|   - Rate limiting         |
|   - Message routing       |
+---------------------------+
    |
    v
+---------------------------+
|   AI Provider (External)  |
|   - OpenAI / Anthropic    |
|   - Your API key only     |
+---------------------------+
```

### Tech Stack

| Component | Technology |
|-----------|-----------|
| **Backend** | Node.js 22, TypeScript, WebSocket (`ws`) |
| **Frontend** | [Lit](https://lit.dev/) web components, Vite |
| **Bundler** | [tsup](https://tsup.egoist.dev/) (backend), [Vite](https://vitejs.dev/) (frontend) |
| **Linter** | [oxlint](https://oxc-project.github.io/) |
| **Testing** | [Vitest](https://vitest.dev/) |
| **Container** | Docker multi-stage build |
| **CI/CD** | GitHub Actions |

---

## Security

### Network Security
- Loopback-only binding by default
- Timing-safe authentication comparison
- Per-IP rate limiting with sliding window
- Content Security Policy headers
- `X-Frame-Options: DENY`
- `X-Content-Type-Options: nosniff`
- Directory traversal prevention

### Startup Security Audit
The gateway runs a security audit on every startup checking for:
- Non-loopback binding without authentication
- Weak or default auth tokens
- Disabled security headers
- Overly permissive CORS
- Insecure session storage
- Missing API keys (informational)

Run the audit manually:
```bash
make security-audit
```

---

## Project Structure

```
openbfd/
  .github/
    workflows/
      ci.yml                # GitHub Actions CI pipeline
  src/                      # Backend gateway source
    index.ts                # Entry point, HTTP server, static file serving
    gateway/
      server.ts             # WebSocket gateway, auth, sessions, chat
    config/
      loader.ts             # Configuration loader (env vars)
    security/
      audit.ts              # Startup security audit
      rate-limiter.ts       # Per-IP sliding window rate limiter
      sanitize.ts           # Input sanitization utilities
    types/
      config.ts             # TypeScript type definitions
    utils/
      logger.ts             # Structured logging (JSON in prod, readable in dev)
  frontend/                 # Web UI source
    index.html              # HTML entry point
    vite.config.ts          # Vite configuration with proxy
    src/
      main.ts               # Frontend entry point
      components/
        app-shell.ts        # Main app component (chat, status, settings)
      utils/
        ws-client.ts        # WebSocket client with auto-reconnection
      styles/
        global.css          # Design system (dark/light themes)
  Dockerfile                # Multi-stage production build
  docker-compose.yml        # Docker Compose with security hardening
  Makefile                  # Developer convenience commands
  .env.example              # Configuration template
  tsconfig.json             # Backend TypeScript configuration
```

---

## Troubleshooting

### Common Issues

**Docker: `docker.sock: connect: no such file or directory`:**
- Docker Desktop is not running. Open Docker Desktop from your Applications folder (macOS) or start the Docker service (Linux: `sudo systemctl start docker`)
- Docker is **optional** — you can run OpenBFD without it using `make dev`

**Port already in use:**
```bash
lsof -i :18789
```
Kill the process using that port, or change `OPENBFD_PORT` in your `.env` file.

**Frontend not loading:**
- Make sure you've built the frontend: `make build-frontend`
- Or use the Vite dev server: `make dev-frontend`

**WebSocket connection failed:**
- Ensure the backend is running: `make dev`
- Check the bind address matches your browser URL
- If using Vite dev server, the proxy handles WebSocket routing automatically

**Docker build fails:**
- Ensure Docker is installed and running
- Check you have enough disk space
- Try `docker system prune` to clean up old images

**No AI responses (demo mode):**
- Set `OPENAI_API_KEY` or `ANTHROPIC_API_KEY` in your `.env` file
- The gateway works without a key but only echoes messages

---

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for development guidelines.

## License

[MIT](LICENSE)
