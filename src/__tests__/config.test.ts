import { describe, it, expect } from "vitest";
import { loadConfig } from "../config/loader.js";

describe("loadConfig", () => {
  it("returns default configuration", () => {
    const config = loadConfig();

    expect(config.gateway.bind).toBe("127.0.0.1");
    expect(config.gateway.port).toBe(18789);
    expect(config.gateway.maxConnections).toBe(100);
    expect(config.gateway.rateLimitPerMinute).toBe(60);
  });

  it("returns default security settings", () => {
    const config = loadConfig();

    expect(config.security.cspEnabled).toBe(true);
    expect(config.security.corsEnabled).toBe(true);
    expect(config.security.requestLogging).toBe(true);
  });

  it("returns default model settings", () => {
    const config = loadConfig();

    expect(config.model.provider).toBe("openai");
    expect(config.model.model).toBe("gpt-4o");
    expect(config.model.maxTokens).toBe(4096);
    expect(config.model.temperature).toBe(0.7);
  });

  it("returns default session settings", () => {
    const config = loadConfig();

    expect(config.session.maxSessions).toBe(50);
    expect(config.session.persist).toBe(false);
  });
});
