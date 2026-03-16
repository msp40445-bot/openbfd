# OpenBFD - Secure AI Assistant Gateway

A clean, secure, isolated AI assistant gateway with a modern web frontend. Inspired by [OpenClaw](https://github.com/openclaw/openclaw) but built from scratch with security-first principles.

## Features

- **Secure by Default** - Binds to loopback (127.0.0.1) only. Auth required for non-local access.
- **Fully Isolated** - Docker container runs as non-root, read-only filesystem, dropped capabilities.
- **Modern Web UI** - Clean chat interface with dark/light themes, real-time WebSocket communication.
- **Multi-Provider AI** - Works with OpenAI, Anthropic, and more. Bring your own API key.
- **Security Audit** - Built-in startup audit checks for misconfigurations.
- **Rate Limiting** - Per-IP rate limiting with sliding window.
- **Zero Data Leaks** - No telemetry, no external calls except to your configured AI provider.

## Quick Start

```bash
# Install dependencies
npm install
cd frontend && npm install && cd ..

# Start development server
npm run dev

# Open http://127.0.0.1:18789 in your browser
```

## Docker

```bash
# Build and run
docker compose up -d

# Or build manually
docker build -t openbfd:local .
docker run -p 18789:18789 --read-only --cap-drop ALL openbfd:local
```

## Configuration

Copy `.env.example` to `.env` and configure:

```bash
cp .env.example .env
# Edit .env with your settings
```

Key settings:
| Variable | Default | Description |
|----------|---------|-------------|
| `OPENBFD_BIND` | `127.0.0.1` | Network bind address |
| `OPENBFD_PORT` | `18789` | Gateway port |
| `OPENBFD_AUTH_TOKEN` | (none) | Auth token for gateway access |
| `OPENAI_API_KEY` | (none) | OpenAI API key for AI responses |
| `OPENBFD_RATE_LIMIT` | `60` | Max requests per minute per IP |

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

## Security

### Docker Hardening
- Runs as non-root user (`node`)
- Read-only root filesystem
- All capabilities dropped except `NET_BIND_SERVICE`
- `no-new-privileges` security option
- Memory limits (512MB)
- Health checks enabled

### Network Security
- Loopback-only binding by default
- Timing-safe authentication comparison
- Per-IP rate limiting
- Content Security Policy headers
- X-Frame-Options: DENY
- X-Content-Type-Options: nosniff
- Directory traversal prevention

### Startup Audit
The gateway runs a security audit on every startup checking for:
- Non-loopback binding without authentication
- Weak or default auth tokens
- Disabled security headers
- Overly permissive CORS
- Insecure session storage

## Project Structure

```
openbfd/
  src/                    # Backend gateway source
    index.ts              # Entry point, HTTP server, static file serving
    gateway/
      server.ts           # WebSocket gateway, auth, sessions, chat
    config/
      loader.ts           # Configuration loader (env vars)
    security/
      audit.ts            # Startup security audit
      rate-limiter.ts     # Per-IP sliding window rate limiter
      sanitize.ts         # Input sanitization utilities
    types/
      config.ts           # TypeScript type definitions
    utils/
      logger.ts           # Structured logging
  frontend/               # Web UI source
    src/
      main.ts             # Frontend entry point
      components/
        app-shell.ts      # Main app component (chat, status, settings)
      utils/
        ws-client.ts      # WebSocket client with reconnection
      styles/
        global.css        # Design system and global styles
  Dockerfile              # Multi-stage production build
  docker-compose.yml      # Docker Compose with security hardening
  .env.example            # Configuration template
```

## License

MIT
