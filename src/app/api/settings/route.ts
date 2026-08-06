// GET /api/settings  → public LLM config (apiKey masked)
// PUT  /api/settings  → update LLM config (provider, openaiBaseUrl, openaiModel, openaiApiKey)

import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getPublicLLMConfig, setLLMConfig } from "@/lib/llm";
import type { LLMProviderName } from "@/lib/llm/types";

export const dynamic = "force-dynamic";

export async function GET() {
  const cfg = await getPublicLLMConfig();
  // Also surface a few helpful env hints (without leaking secrets) so the UI
  // can explain why a provider is or isn't available.
  const envHints = {
    hasZaiSdk: true, // z-ai-web-dev-sdk is bundled; works when the platform key is present
    noteCount: await db.note.count().catch(() => 0),
  };
  return NextResponse.json({ config: cfg, env: envHints });
}

export async function PUT(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  const b = body as Record<string, unknown>;

  const patch: {
    provider?: LLMProviderName;
    openaiBaseUrl?: string;
    openaiModel?: string;
    openaiApiKey?: string;
  } = {};

  if (typeof b.provider === "string") {
    if (b.provider !== "zai" && b.provider !== "openai") {
      return NextResponse.json(
        { error: "provider must be 'zai' or 'openai'" },
        { status: 400 }
      );
    }
    patch.provider = b.provider as LLMProviderName;
  }

  if (typeof b.openaiBaseUrl === "string") {
    const url = b.openaiBaseUrl.trim();
    if (url && !/^https?:\/\//i.test(url)) {
      return NextResponse.json(
        { error: "openaiBaseUrl має починатися з http:// або https://" },
        { status: 400 }
      );
    }
    patch.openaiBaseUrl = url;
  }

  if (typeof b.openaiModel === "string") {
    patch.openaiModel = b.openaiModel.trim().slice(0, 100);
  }

  if (typeof b.openaiApiKey === "string") {
    // Special sentinels (sent from the UI so it never needs to echo the real key):
    //   "__keep"  → don't touch the saved key
    //   "__clear" → delete the saved key (store empty string)
    // Anything else is treated as a new key value (capped).
    if (b.openaiApiKey === "__keep") {
      // skip — leave patch.openaiApiKey unset
    } else if (b.openaiApiKey === "__clear") {
      patch.openaiApiKey = "";
    } else {
      patch.openaiApiKey = b.openaiApiKey.slice(0, 500);
    }
  }

  try {
    // setLLMConfig already calls invalidateLLMConfigCache() internally.
    await setLLMConfig(patch);
  } catch (err) {
    console.warn("[mindvault] settings PUT failed:", err);
    return NextResponse.json(
      { error: "Не вдалося зберегти налаштування" },
      { status: 500 }
    );
  }

  const cfg = await getPublicLLMConfig();
  return NextResponse.json({ config: cfg });
}
