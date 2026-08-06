// LLM provider factory + settings reader.
//
// Reads the active provider config from the `Setting` table (with env-var
// fallbacks) and returns the right provider instance. Caches the parsed
// config for a few seconds so we don't hit the DB on every chat call.
//
// Settings keys (all optional; defaults live in types.ts DEFAULT_CONFIG):
//   llm.provider        — "zai" | "openai"
//   llm.openai.baseUrl  — e.g. http://localhost:52625/v1
//   llm.openai.model    — e.g. llama3.2:1b
//   llm.openai.apiKey   — optional bearer token

import { db } from "@/lib/db";
import { decrypt, encrypt } from "@/lib/crypto";
import {
  DEFAULT_CONFIG,
  type LLMConfig,
  type LLMProvider,
  type LLMProviderName,
} from "@/lib/llm/types";
import { zaiProvider } from "@/lib/llm/zai-provider";
import { createOpenAIProvider } from "@/lib/llm/openai-provider";


const ENCRYPTED_SETTING_PREFIX = "enc:v1:";

function encodeSecretSetting(value: string): string {
  if (!value) return "";
  const payload = encrypt(value);
  return `${ENCRYPTED_SETTING_PREFIX}${payload.iv}:${payload.content}`;
}

function decodeSecretSetting(value: string): string {
  if (!value.startsWith(ENCRYPTED_SETTING_PREFIX)) return value;
  const packed = value.slice(ENCRYPTED_SETTING_PREFIX.length);
  const separator = packed.indexOf(":");
  if (separator < 1) return "";
  const iv = packed.slice(0, separator);
  const content = packed.slice(separator + 1);
  return decrypt(content, iv);
}

const SETTING_KEYS = {
  provider: "llm.provider",
  baseUrl: "llm.openai.baseUrl",
  model: "llm.openai.model",
  apiKey: "llm.openai.apiKey",
} as const;

// Tiny in-memory cache so we don't query the Setting table on every chat.
// Invalidated by the settings PUT route + TTL.
let _cache: { config: LLMConfig; expiresAt: number } | null = null;
const CACHE_TTL_MS = 5_000;

function isProviderName(s: string): s is LLMProviderName {
  return s === "zai" || s === "openai";
}

async function readConfigUncached(): Promise<LLMConfig> {
  try {
    const rows = await db.setting.findMany({
      where: { key: { in: Object.values(SETTING_KEYS) } },
    });
    const map = new Map(rows.map((r) => [r.key, r.value]));

    // Resolve each field with precedence: DB Setting → env var → default.
    // (DB wins so the runtime UI toggle actually takes effect.)
    const providerRaw = map.get(SETTING_KEYS.provider) ?? "";
    const envProvider = process.env.LLM_PROVIDER as LLMProviderName | undefined;
    const provider: LLMProviderName = isProviderName(providerRaw)
      ? providerRaw
      : isProviderName(envProvider ?? "")
        ? (envProvider as LLMProviderName)
        : DEFAULT_CONFIG.provider;

    const openaiBaseUrl =
      map.get(SETTING_KEYS.baseUrl) ||
      process.env.OPENAI_BASE_URL ||
      DEFAULT_CONFIG.openaiBaseUrl;
    const openaiModel =
      map.get(SETTING_KEYS.model) ||
      process.env.OPENAI_MODEL ||
      DEFAULT_CONFIG.openaiModel;
    const storedApiKey = map.get(SETTING_KEYS.apiKey) ?? "";
    const openaiApiKey = storedApiKey
      ? decodeSecretSetting(storedApiKey)
      : process.env.OPENAI_API_KEY || DEFAULT_CONFIG.openaiApiKey;

    return { provider, openaiBaseUrl, openaiModel, openaiApiKey };
  } catch (err) {
    // DB not ready (e.g. during db:push) — fall back to env/defaults.
    console.warn("[mindvault][llm] settings read failed, using defaults:", err);
    return {
      provider: (process.env.LLM_PROVIDER as LLMProviderName) || DEFAULT_CONFIG.provider,
      openaiBaseUrl: process.env.OPENAI_BASE_URL || DEFAULT_CONFIG.openaiBaseUrl,
      openaiModel: process.env.OPENAI_MODEL || DEFAULT_CONFIG.openaiModel,
      openaiApiKey: process.env.OPENAI_API_KEY || DEFAULT_CONFIG.openaiApiKey,
    };
  }
}

/**
 * Read the active LLM config (provider + OpenAI-compatible base URL / model /
 * API key). Results are cached in-memory for `CACHE_TTL_MS` to avoid hitting
 * the Setting table on every chat call; call `invalidateLLMConfigCache()`
 * after writes.
 */
export async function getLLMConfig(): Promise<LLMConfig> {
  if (_cache && Date.now() < _cache.expiresAt) return _cache.config;
  const config = await readConfigUncached();
  _cache = { config, expiresAt: Date.now() + CACHE_TTL_MS };
  return config;
}

/** Force a re-read on next getLLMConfig() — called after settings update. */
function invalidateLLMConfigCache(): void {
  _cache = null;
}

/**
 * Resolve the active `LLMProvider` instance based on the current config:
 * `createOpenAIProvider(cfg)` when `provider === 'openai'`, otherwise the
 * shared `zaiProvider`.
 */
export async function getLLMProvider(): Promise<LLMProvider> {
  const cfg = await getLLMConfig();
  if (cfg.provider === "openai") {
    return createOpenAIProvider(cfg);
  }
  return zaiProvider;
}

/** Public config for the UI (apiKey masked). */
export async function getPublicLLMConfig(): Promise<{
  provider: LLMProviderName;
  openaiBaseUrl: string;
  openaiModel: string;
  hasOpenaiApiKey: boolean;
}> {
  const cfg = await getLLMConfig();
  return {
    provider: cfg.provider,
    openaiBaseUrl: cfg.openaiBaseUrl,
    openaiModel: cfg.openaiModel,
    hasOpenaiApiKey: !!cfg.openaiApiKey.trim(),
  };
}

/**
 * Persist a partial config update to the `Setting` table (each provided
 * field is upserted independently) and invalidate the in-memory cache so the
 * next `getLLMConfig()` reflects the change.
 */
export async function setLLMConfig(patch: Partial<LLMConfig>): Promise<void> {
  const writes: Array<{ key: string; value: string }> = [];
  if (patch.provider && isProviderName(patch.provider)) {
    writes.push({ key: SETTING_KEYS.provider, value: patch.provider });
  }
  if (typeof patch.openaiBaseUrl === "string") {
    writes.push({ key: SETTING_KEYS.baseUrl, value: patch.openaiBaseUrl });
  }
  if (typeof patch.openaiModel === "string") {
    writes.push({ key: SETTING_KEYS.model, value: patch.openaiModel });
  }
  if (typeof patch.openaiApiKey === "string") {
    writes.push({ key: SETTING_KEYS.apiKey, value: encodeSecretSetting(patch.openaiApiKey) });
  }
  if (writes.length === 0) return;
  for (const w of writes) {
    await db.setting.upsert({
      where: { key: w.key },
      create: { key: w.key, value: w.value },
      update: { value: w.value },
    });
  }
  invalidateLLMConfigCache();
}
