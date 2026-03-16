/**
 * Ollama client for OpenBFD.
 *
 * Handles communication with a local Ollama instance for model discovery
 * and chat completions. Inspired by OpenClaw's ollama-models.ts and
 * ollama-stream.ts patterns, simplified for OpenBFD's use case.
 *
 * Zero external dependencies - uses native fetch API.
 */

import { logger } from "../utils/logger.js";

export const OLLAMA_DEFAULT_BASE_URL = "http://127.0.0.1:11434";

export interface OllamaModel {
  name: string;
  modified_at?: string;
  size?: number;
  digest?: string;
  details?: {
    family?: string;
    parameter_size?: string;
    quantization_level?: string;
    format?: string;
  };
}

export interface OllamaTagsResponse {
  models?: OllamaModel[];
}

export interface OllamaChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

interface OllamaChatRequest {
  model: string;
  messages: OllamaChatMessage[];
  stream: boolean;
  options?: Record<string, unknown>;
}

interface OllamaChatResponse {
  model: string;
  created_at: string;
  message: {
    role: "assistant";
    content: string;
  };
  done: boolean;
  total_duration?: number;
  prompt_eval_count?: number;
  eval_count?: number;
}

export interface OllamaStatus {
  reachable: boolean;
  baseUrl: string;
  models: OllamaModel[];
  error?: string;
}

/**
 * Resolve the Ollama base URL, stripping /v1 suffix if present.
 */
export function resolveOllamaBaseUrl(configuredUrl?: string): string {
  if (!configuredUrl) return OLLAMA_DEFAULT_BASE_URL;
  const trimmed = configuredUrl.replace(/\/+$/, "");
  return trimmed.replace(/\/v1$/i, "");
}

/**
 * Fetch available models from a running Ollama instance.
 */
export async function fetchOllamaModels(baseUrl: string): Promise<OllamaStatus> {
  try {
    const response = await fetch(`${baseUrl}/api/tags`, {
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) {
      return { reachable: true, baseUrl, models: [], error: `HTTP ${response.status}` };
    }
    const data = (await response.json()) as OllamaTagsResponse;
    const models = (data.models ?? []).filter((m) => m.name);
    return { reachable: true, baseUrl, models };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { reachable: false, baseUrl, models: [], error: message };
  }
}

/**
 * Send a chat completion request to Ollama (non-streaming).
 */
export async function ollamaChat(
  baseUrl: string,
  model: string,
  messages: OllamaChatMessage[],
  options?: { maxTokens?: number; temperature?: number },
): Promise<{ content: string; model: string; promptTokens: number; completionTokens: number }> {
  const ollamaOptions: Record<string, unknown> = {};
  if (options?.temperature !== undefined) {
    ollamaOptions.temperature = options.temperature;
  }
  if (options?.maxTokens !== undefined) {
    ollamaOptions.num_predict = options.maxTokens;
  }

  const body: OllamaChatRequest = {
    model,
    messages,
    stream: false,
    options: Object.keys(ollamaOptions).length > 0 ? ollamaOptions : undefined,
  };

  const response = await fetch(`${baseUrl}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(120_000), // 2 min timeout for slow models
  });

  if (!response.ok) {
    const errorText = await response.text().catch(() => "unknown error");
    throw new Error(`Ollama API error ${response.status}: ${errorText}`);
  }

  const data = (await response.json()) as OllamaChatResponse;
  return {
    content: data.message.content,
    model: data.model,
    promptTokens: data.prompt_eval_count ?? 0,
    completionTokens: data.eval_count ?? 0,
  };
}

/**
 * Stream a chat completion from Ollama, yielding content chunks.
 */
export async function* ollamaChatStream(
  baseUrl: string,
  model: string,
  messages: OllamaChatMessage[],
  options?: { maxTokens?: number; temperature?: number; signal?: AbortSignal },
): AsyncGenerator<{ content: string; done: boolean; model?: string; promptTokens?: number; completionTokens?: number }> {
  const ollamaOptions: Record<string, unknown> = {};
  if (options?.temperature !== undefined) {
    ollamaOptions.temperature = options.temperature;
  }
  if (options?.maxTokens !== undefined) {
    ollamaOptions.num_predict = options.maxTokens;
  }

  const body: OllamaChatRequest = {
    model,
    messages,
    stream: true,
    options: Object.keys(ollamaOptions).length > 0 ? ollamaOptions : undefined,
  };

  const response = await fetch(`${baseUrl}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: options?.signal ?? AbortSignal.timeout(120_000),
  });

  if (!response.ok) {
    const errorText = await response.text().catch(() => "unknown error");
    throw new Error(`Ollama API error ${response.status}: ${errorText}`);
  }

  if (!response.body) {
    throw new Error("Ollama API returned empty response body");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;

        try {
          const chunk = JSON.parse(trimmed) as OllamaChatResponse;
          if (chunk.done) {
            yield {
              content: chunk.message?.content ?? "",
              done: true,
              model: chunk.model,
              promptTokens: chunk.prompt_eval_count,
              completionTokens: chunk.eval_count,
            };
          } else if (chunk.message?.content) {
            yield { content: chunk.message.content, done: false };
          }
        } catch {
          logger.warn(`Skipping malformed NDJSON line: ${trimmed.slice(0, 120)}`);
        }
      }
    }

    // Process remaining buffer
    if (buffer.trim()) {
      try {
        const chunk = JSON.parse(buffer.trim()) as OllamaChatResponse;
        yield {
          content: chunk.message?.content ?? "",
          done: chunk.done,
          model: chunk.model,
          promptTokens: chunk.prompt_eval_count,
          completionTokens: chunk.eval_count,
        };
      } catch {
        logger.warn(`Skipping malformed trailing data: ${buffer.trim().slice(0, 120)}`);
      }
    }
  } finally {
    reader.releaseLock();
  }
}

/**
 * Check if Ollama is reachable.
 */
export async function checkOllamaHealth(baseUrl: string): Promise<boolean> {
  try {
    const response = await fetch(`${baseUrl}/api/tags`, {
      signal: AbortSignal.timeout(3000),
    });
    return response.ok;
  } catch {
    return false;
  }
}

/**
 * Format model size for display (e.g., 4.1 GB).
 */
export function formatModelSize(bytes?: number): string {
  if (!bytes) return "Unknown";
  const gb = bytes / (1024 * 1024 * 1024);
  if (gb >= 1) return `${gb.toFixed(1)} GB`;
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(0)} MB`;
}
