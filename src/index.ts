/**
 * OpenBFD - Secure AI Assistant Gateway
 *
 * Entry point for the gateway server. Starts the WebSocket control plane
 * and serves the frontend UI. All network binding defaults to loopback
 * (127.0.0.1) for security.
 */

import { createServer } from "node:http";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { readFileSync, existsSync } from "node:fs";
import { config as loadEnv } from "dotenv";
import { GatewayServer } from "./gateway/server.js";
import { loadConfig } from "./config/loader.js";
import { runSecurityAudit } from "./security/audit.js";
import { logger } from "./utils/logger.js";

const __dirname = dirname(fileURLToPath(import.meta.url));

async function main() {
  // Load .env file before reading configuration
  loadEnv();

  logger.info("OpenBFD Gateway starting...");

  // Load configuration
  const config = loadConfig();

  // Run security audit on startup
  const auditResult = runSecurityAudit(config);
  if (auditResult.issues.length > 0) {
    logger.warn(`Security audit found ${auditResult.issues.length} issue(s):`);
    for (const issue of auditResult.issues) {
      logger.warn(`  [${issue.severity}] ${issue.message}`);
    }
  } else {
    logger.info("Security audit passed - no issues found");
  }

  // Create HTTP server
  const httpServer = createServer((req, res) => {
    // Serve frontend static files
    const frontendDir = resolve(__dirname, "../frontend/dist");

    if (req.url === "/healthz" || req.url === "/health") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ status: "ok", timestamp: new Date().toISOString() }));
      return;
    }

    if (req.url === "/readyz" || req.url === "/ready") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ status: "ready", timestamp: new Date().toISOString() }));
      return;
    }

    // API routes
    if (req.url?.startsWith("/api/")) {
      gateway.handleHttpRequest(req, res);
      return;
    }

    // Static file serving for frontend
    serveFrontend(req, res, frontendDir);
  });

  // Initialize WebSocket gateway
  const gateway = new GatewayServer({
    server: httpServer,
    config,
  });

  // Bind to configured host (defaults to loopback for security)
  const bindHost = config.gateway.bind;
  const port = config.gateway.port;

  httpServer.listen(port, bindHost, () => {
    logger.info(`Gateway listening on ${bindHost}:${port}`);
    logger.info(`Frontend UI: http://${bindHost}:${port}`);
    logger.info(`Health check: http://${bindHost}:${port}/healthz`);
    logger.info(`WebSocket: ws://${bindHost}:${port}/ws`);
  });

  // Graceful shutdown
  const shutdown = () => {
    logger.info("Shutting down gracefully...");
    gateway.close();
    httpServer.close(() => {
      logger.info("Server closed");
      process.exit(0);
    });
    setTimeout(() => {
      logger.error("Forced shutdown after timeout");
      process.exit(1);
    }, 10_000);
  };

  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}

function serveFrontend(
  req: import("node:http").IncomingMessage,
  res: import("node:http").ServerResponse,
  frontendDir: string,
) {
  const url = req.url === "/" ? "/index.html" : req.url ?? "/index.html";
  const filePath = resolve(frontendDir, url.slice(1));

  // Security: prevent directory traversal
  if (!filePath.startsWith(frontendDir)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  if (!existsSync(filePath)) {
    // SPA fallback - serve index.html for client-side routing
    const indexPath = resolve(frontendDir, "index.html");
    if (existsSync(indexPath)) {
      res.writeHead(200, {
        "Content-Type": "text/html",
        "X-Content-Type-Options": "nosniff",
        "X-Frame-Options": "DENY",
        "Content-Security-Policy": "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self' ws://127.0.0.1:*",
      });
      res.end(readFileSync(indexPath));
      return;
    }
    res.writeHead(404);
    res.end("Not Found");
    return;
  }

  const ext = filePath.split(".").pop() ?? "";
  const contentTypes: Record<string, string> = {
    html: "text/html",
    css: "text/css",
    js: "application/javascript",
    json: "application/json",
    png: "image/png",
    svg: "image/svg+xml",
    ico: "image/x-icon",
    woff2: "font/woff2",
    woff: "font/woff",
  };

  res.writeHead(200, {
    "Content-Type": contentTypes[ext] ?? "application/octet-stream",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Cache-Control": ext === "html" ? "no-cache" : "public, max-age=31536000, immutable",
  });
  res.end(readFileSync(filePath));
}

main().catch((err) => {
  logger.error("Fatal startup error:", err);
  process.exit(1);
});
