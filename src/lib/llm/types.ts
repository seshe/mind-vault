// LLM provider abstraction.
//
// Mind Vault supports two kinds of LLM backends:
//   1. `openai`  — any OpenAI-compatible `/v1/chat/completions` endpoint
//                  (the default for the standalone local-first application).
//   2. `zai`     — the optional Z.ai cloud API via `z-ai-web-dev-sdk` when
//                  the deployment environment provides its credentials.
//                  This is how local runtimes integrate:
//                    • FastFlowLM  → `flm serve` on http://localhost:52625
//                    • Ollama      → `ollama serve` on http://localhost:11434
//                    • LM Studio   → http://localhost:1234/v1
//                  All expose the same OpenAI chat-completions shape.
//
// The active provider is chosen at runtime from the `Setting` table (key
// `llm.provider`), with env-var fallbacks. This lets the user flip between
// cloud and local without editing `.env` or restarting.
//
// SECURITY: the provider only ever receives ALREADY-FILTERED prompts (the
// sensitive detector + masked search index gate everything before this
// layer). Secrets never reach either provider.

export type LLMProviderName = "zai" | "openai";

export interface ChatResult {
  /** The assistant's text reply, or null if the call failed / returned empty. */
  content: string | null;
  /** Which provider actually answered (useful for UI status + logging). */
  provider: LLMProviderName;
}

export interface LLMProvider {
  readonly name: LLMProviderName;
  /**
   * Send a single-turn chat (system + user) and return the assistant text.
   * Must NOT throw — return `{ content: null, provider }` on failure so the
   * caller can degrade gracefully (local fallback) instead of 500-ing.
   */
  chat(systemPrompt: string, userContent: string): Promise<ChatResult>;
  /** Lightweight liveness probe used by the settings "Test connection" UI. */
  ping(): Promise<{ ok: boolean; detail: string }>;
}

export interface LLMConfig {
  provider: LLMProviderName;
  // openai-compatible settings (only used when provider === "openai")
  openaiBaseUrl: string; // e.g. http://localhost:52625/v1
  openaiModel: string; // e.g. llama3.2:1b
  openaiApiKey: string; // optional; FastFlowLM/Ollama accept any placeholder
}

export const DEFAULT_CONFIG: LLMConfig = {
  provider: "openai",
  openaiBaseUrl: "http://localhost:52625/v1",
  openaiModel: "llama3.2:1b",
  openaiApiKey: "",
};
