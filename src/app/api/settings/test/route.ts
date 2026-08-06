// POST /api/settings/test → ping the currently-configured (or provided) provider.
// Body (optional): { provider?, openaiBaseUrl?, openaiModel?, openaiApiKey? }
//   - If fields are omitted, the saved config is used.
//   - If openaiApiKey is omitted, the saved key (if any) is used.
//
// Always returns HTTP 200 with { provider, ok, detail } — never a 500 — so the
// frontend can always surface the actual failure reason to the user instead of
// a generic "couldn't check connection".

import { NextResponse } from "next/server";
import { getLLMConfig } from "@/lib/llm";
import { zaiProvider } from "@/lib/llm/zai-provider";
import { createOpenAIProvider } from "@/lib/llm/openai-provider";
import type { LLMConfig, LLMProviderName } from "@/lib/llm/types";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  let body: Record<string, unknown> = {};
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    // empty body is fine — we'll just use saved config
  }

  try {
    const saved = await getLLMConfig();

    const provider: LLMProviderName =
      body.provider === "zai" || body.provider === "openai"
        ? (body.provider as LLMProviderName)
        : saved.provider;

    // Build a merged config for the probe: provided values override saved.
    const probeCfg: LLMConfig = {
      provider,
      openaiBaseUrl:
        typeof body.openaiBaseUrl === "string" && body.openaiBaseUrl.trim()
          ? body.openaiBaseUrl
          : saved.openaiBaseUrl,
      openaiModel:
        typeof body.openaiModel === "string" && body.openaiModel.trim()
          ? body.openaiModel
          : saved.openaiModel,
      openaiApiKey:
        typeof body.openaiApiKey === "string" && body.openaiApiKey.length > 0
          ? body.openaiApiKey === "__keep"
            ? saved.openaiApiKey
            : body.openaiApiKey
          : saved.openaiApiKey,
    };

    const impl = provider === "openai" ? createOpenAIProvider(probeCfg) : zaiProvider;
    const result = await impl.ping();
    return NextResponse.json({ provider, ...result });
  } catch (err) {
    // Catch ANY uncaught error so the frontend gets a real message instead of
    // a generic 500. Log it server-side too for docker compose logs.
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[mindvault] settings/test failed:", err);
    return NextResponse.json({
      provider: "unknown",
      ok: false,
      detail: `Внутрішня помилка сервера: ${msg}`,
    });
  }
}
