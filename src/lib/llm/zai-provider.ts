// Z.ai cloud LLM provider — wraps `z-ai-web-dev-sdk`.
//
// This is the original backend. Per the LLM skill, system prompts go as a
// message with role "assistant" and `thinking` is disabled.

import ZAI from "z-ai-web-dev-sdk";
import type { ChatResult, LLMProvider } from "@/lib/llm/types";

let _zai: ZAI | null = null;
async function getZai(): Promise<ZAI> {
  if (!_zai) {
    _zai = await ZAI.create();
  }
  return _zai;
}

export const zaiProvider: LLMProvider = {
  name: "zai",

  async chat(systemPrompt: string, userContent: string): Promise<ChatResult> {
    try {
      const zai = await getZai();
      const completion = await zai.chat.completions.create({
        messages: [
          // Per the LLM skill: system prompt goes as an `assistant` message.
          { role: "assistant", content: systemPrompt },
          { role: "user", content: userContent },
        ],
        thinking: { type: "disabled" },
      });
      const out = completion?.choices?.[0]?.message?.content;
      if (!out || !out.trim()) return { content: null, provider: "zai" };
      return { content: out, provider: "zai" };
    } catch (err) {
      console.warn("[mindvault][zai] chat failed:", err);
      return { content: null, provider: "zai" };
    }
  },

  async ping(): Promise<{ ok: boolean; detail: string }> {
    try {
      const zai = await getZai();
      const completion = await zai.chat.completions.create({
        messages: [
          { role: "assistant", content: "You are a connectivity probe. Reply with exactly: OK" },
          { role: "user", content: "ping" },
        ],
        thinking: { type: "disabled" },
      });
      const out = completion?.choices?.[0]?.message?.content;
      if (out && out.trim()) {
        return { ok: true, detail: `Z.ai API відповів: "${out.trim().slice(0, 40)}"` };
      }
      return { ok: false, detail: "Z.ai API повернув порожню відповідь" };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { ok: false, detail: `Z.ai API недоступний: ${msg}` };
    }
  },
};
