// OpenAI-compatible LLM provider.
//
// Works with any server that implements POST /v1/chat/completions:
//   • FastFlowLM   → `flm serve`                (http://localhost:52625/v1)
//   • Ollama       → `ollama serve`             (http://localhost:11434/v1)
//   • LM Studio    → developer server           (http://localhost:1234/v1)
//   • llama.cpp    → `llama-server`             (http://localhost:8080/v1)
//
// The base URL is user-configurable in the settings UI. We normalize it so
// that both "http://host:52625" and "http://host:52625/v1" work.

import type { ChatResult, LLMProvider, LLMConfig } from "@/lib/llm/types";

function normalizeBaseUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, ""); // strip trailing slashes
  if (!trimmed) return "";
  // Ensure it ends with /v1 (the OpenAI path root). If the user already
  // included /v1 we don't duplicate it.
  if (/\/v\d+$/.test(trimmed)) return trimmed;
  return `${trimmed}/v1`;
}

interface OpenAIChatResponse {
  choices?: Array<{ message?: { content?: string } }>;
  error?: { message?: string };
}

/**
 * Build an `LLMProvider` that talks to any OpenAI-compatible
 * `/v1/chat/completions` endpoint (FastFlowLM, Ollama, LM Studio, llama.cpp…).
 * The base URL is normalized so both `http://host:52625` and
 * `http://host:52625/v1` work. `chat()` never throws — it returns
 * `{ content: null, provider: 'openai' }` on any failure.
 */
export function createOpenAIProvider(cfg: Pick<LLMConfig, "openaiBaseUrl" | "openaiModel" | "openaiApiKey">): LLMProvider {
  return {
    name: "openai",

    async chat(systemPrompt: string, userContent: string): Promise<ChatResult> {
      const base = normalizeBaseUrl(cfg.openaiBaseUrl);
      if (!base) {
        console.warn("[mindvault][openai] no base URL configured");
        return { content: null, provider: "openai" };
      }
      try {
        const headers: Record<string, string> = {
          "Content-Type": "application/json",
        };
        // FastFlowLM / Ollama don't need a key, but the header is harmless.
        // Send it only if configured (some local servers reject empty auth).
        const key = cfg.openaiApiKey.trim();
        if (key) headers["Authorization"] = `Bearer ${key}`;

        const res = await fetch(`${base}/chat/completions`, {
          method: "POST",
          headers,
          body: JSON.stringify({
            model: cfg.openaiModel || "llama3.2:1b",
            messages: [
              { role: "system", content: systemPrompt },
              { role: "user", content: userContent },
            ],
            // Keep it cheap & deterministic for classification/search tasks.
            temperature: 0.2,
            stream: false,
          }),
          // Local servers should answer fast; don't hang the UI forever.
          signal: AbortSignal.timeout(60_000),
        });

        if (!res.ok) {
          const txt = await res.text().catch(() => "");
          console.warn(`[mindvault][openai] HTTP ${res.status}: ${txt.slice(0, 200)}`);
          return { content: null, provider: "openai" };
        }

        const data = (await res.json()) as OpenAIChatResponse;
        if (data.error?.message) {
          console.warn(`[mindvault][openai] API error: ${data.error.message}`);
          return { content: null, provider: "openai" };
        }
        const out = data.choices?.[0]?.message?.content;
        if (!out || !out.trim()) return { content: null, provider: "openai" };
        return { content: out, provider: "openai" };
      } catch (err) {
        console.warn("[mindvault][openai] chat failed:", err);
        return { content: null, provider: "openai" };
      }
    },

    async ping(): Promise<{ ok: boolean; detail: string }> {
      const base = normalizeBaseUrl(cfg.openaiBaseUrl);
      if (!base) return { ok: false, detail: "Базовий URL не налаштований" };
      try {
        const headers: Record<string, string> = { "Content-Type": "application/json" };
        const key = cfg.openaiApiKey.trim();
        if (key) headers["Authorization"] = `Bearer ${key}`;

        const res = await fetch(`${base}/chat/completions`, {
          method: "POST",
          headers,
          body: JSON.stringify({
            model: cfg.openaiModel || "llama3.2:1b",
            messages: [
              { role: "system", content: "You are a connectivity probe. Reply with exactly: OK" },
              { role: "user", content: "ping" },
            ],
            temperature: 0,
            stream: false,
            max_tokens: 5,
          }),
          signal: AbortSignal.timeout(15_000),
        });
        if (!res.ok) {
          const txt = await res.text().catch(() => "");
          return { ok: false, detail: `HTTP ${res.status}: ${txt.slice(0, 120) || res.statusText}` };
        }
        const data = (await res.json()) as OpenAIChatResponse;
        const out = data.choices?.[0]?.message?.content;
        if (out && out.trim()) {
          return { ok: true, detail: `Локальна LLM відповіла: "${out.trim().slice(0, 40)}" (${cfg.openaiModel})` };
        }
        if (data.error?.message) {
          return { ok: false, detail: `Помилка: ${data.error.message.slice(0, 120)}` };
        }
        return { ok: false, detail: "Порожня відповідь від локальної LLM" };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return { ok: false, detail: `Не вдалося з'єднатись з ${base}: ${msg}` };
      }
    },
  };
}
