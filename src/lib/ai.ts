// Mind Vault — LLM wrappers.
//
// This layer is provider-agnostic: the actual chat call is delegated to the
// active LLMProvider (Z.ai cloud OR a local OpenAI-compatible server such as
// FastFlowLM / Ollama / LM Studio). See `src/lib/llm/`.
//
// SECURITY MODEL (unchanged regardless of provider):
//   - `classifyNonSensitive` is only ever called with content that the local
//     detector has cleared as non-sensitive. This is the ONLY path where raw
//     content leaves the server to the LLM.
//   - `classifySensitiveFromDescription` is only called with the user's SHORT
//     description, and only AFTER `detectSensitive(description)` returns
//     isSensitive=false. The raw secret is NEVER passed here.
//   - `semanticSearch` is fed a pre-masked index built by `notes.ts`, where
//     sensitive notes already have `summary`/`description` set to null. The
//     LLM never sees secret content (or sensitive summaries).

import type {
  LLMResult,
  PublicType,
  SearchIndexItem,
  SensitiveType,
} from "@/lib/types";
import { detectSensitive, inferTypeLocally, isSafeSecretTitle } from "@/lib/classifier";
import { getLLMProvider } from "@/lib/llm";

// --- JSON parsing helper -------------------------------------------------
/**
 * Robustly parse a JSON object out of an LLM response that may include
 * markdown fences, prose, or trailing junk. Returns null on failure.
 */
export function parseJsonLoose<T = unknown>(text: string): T | null {
  if (!text) return null;
  let s = text.trim();
  // Strip leading ```json / ``` and trailing ```.
  s = s.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "");
  // Slice from first `{` to last `}`.
  const first = s.indexOf("{");
  const last = s.lastIndexOf("}");
  if (first === -1 || last === -1 || last <= first) {
    // Maybe it's an array? Try that too.
    const fa = s.indexOf("[");
    const la = s.lastIndexOf("]");
    if (fa !== -1 && la > fa) {
      s = s.slice(fa, la + 1);
    } else {
      return null;
    }
  } else {
    s = s.slice(first, last + 1);
  }
  try {
    return JSON.parse(s) as T;
  } catch {
    // Last-ditch: remove control chars and try again.
    try {
      const cleaned = s.replace(/[\u0000-\u001F]+/g, "");
      return JSON.parse(cleaned) as T;
    } catch {
      return null;
    }
  }
}

// --- low-level chat helper ----------------------------------------------
// Delegates to the active LLM provider (Z.ai or local OpenAI-compatible).
// Never throws — returns null on failure so callers can fall back locally.
async function chatOnce(systemPrompt: string, userContent: string): Promise<string | null> {
  try {
    const provider = await getLLMProvider();
    const { content, provider: used } = await provider.chat(systemPrompt, userContent);
    if (!content || !content.trim()) return null;
    // Lightweight server log so the user can see which backend answered.
    console.log(`[mindvault][llm] chat via ${used}, ${content.length} chars`);
    return content;
  } catch (err) {
    console.warn("[mindvault] LLM call failed:", err);
    return null;
  }
}

// --- classify non-sensitive content -------------------------------------
const PUBLIC_TYPES_LIST =
  "instruction, command, code, link, config, note, contact, snippet";

const CLASSIFY_NS_SYSTEM =
  "Ти — асистент-класифікатор особистого сховища нотаток. " +
  "Отримуєш шмат даних (можливо з коротким описом користувача). " +
  "Визнач тип і створи метадані. Доступні типи: " +
  PUBLIC_TYPES_LIST +
  ". instruction = покрокові інструкції/how-to; command = shell-команди/one-liners; " +
  "code = сніпет коду; link = URL/посилання; config = JSON/YAML/env конфігурація; " +
  "note = загальна нотатка; contact = контакт; snippet = шаблон тексту. " +
  "Поверни ТІЛЬКИ валідний JSON без markdown-огорожі.";

/** Map a UI language code to a human-readable name for the LLM prompt. */
function langName(lang?: string): string {
  if (lang === "uk") return "українською";
  return "English";
}

interface ClassifyNSPayload {
  data: string;
  description: string;
  hintType?: string;
  existingTags?: string[];
}

/**
 * Classify a NON-sensitive note via the LLM: derive title, type, summary,
 * tags, and keywords from the raw content. The raw content is sent to the
 * LLM only because the local detector has already cleared it as non-sensitive.
 *
 * Falls back to a local heuristic title/type with empty tags/keywords if the
 * LLM is unavailable or returns unparseable JSON.
 *
 * @param raw Raw note content (cleared as non-sensitive by `detectSensitive`).
 * @param note Optional short user-supplied description.
 * @param hintType Optional type hint from the user (LLM may override).
 * @param existingTags Tags already in the vault — the LLM is instructed to
 *   reuse matching ones before creating new tags (dedup).
 */
export async function classifyNonSensitive(
  raw: string,
  note?: string | null,
  hintType?: string | null,
  existingTags?: string[],
  lang?: string
): Promise<LLMResult> {
  const payload: ClassifyNSPayload = {
    data: raw,
    description: note ?? "",
  };
  if (hintType) payload.hintType = hintType;
  if (existingTags && existingTags.length > 0) payload.existingTags = existingTags;

  // Tag dedup instruction: tell the LLM which tags already exist so it
  // reuses them instead of spawning near-duplicates (пароль/паролі/password).
  const tagInstruction = existingTags && existingTags.length > 0
    ? "\n\nВАЖЛИВО про теги: ось теги, що вже існують у сховищі: " +
      JSON.stringify(existingTags) +
      ". Спершу спробуй ПЕРЕВИКОРИСТАТИ існуючі теги, які підходять за змістом " +
      "(напр. якщо є «пароль», не створюй «паролі»). Створюй новий тег ТІЛЬКИ якщо " +
      "жоден існуючий не підходить. Теги пиши малою літерою, без пробілів на кінцях."
    : "";

  const user =
    JSON.stringify(payload) +
    tagInstruction +
    `\n\nВАЖЛИВО: Generate title and summary in ${langName(lang)}. Tags and keywords in the language that best matches the content.` +
    "\n\nПоверни ТІЛЬКИ JSON у такому форматі:\n" +
    '{ "title": string (<=60 chars), ' +
    '"type": one of [' + PUBLIC_TYPES_LIST + "], " +
    '"summary": string (1-2 sentences), ' +
    '"tags": string[] (2-5, prefer existing), ' +
    '"keywords": string[] (3-8) }' +
    (hintType ? `\nHint type: ${hintType} (override if doesn't fit).` : "");

  const resp = await chatOnce(CLASSIFY_NS_SYSTEM, user);
  const parsed = parseJsonLoose<{
    title?: unknown;
    type?: unknown;
    summary?: unknown;
    tags?: unknown;
    keywords?: unknown;
  }>(resp ?? "");

  if (parsed) {
    const title =
      typeof parsed.title === "string" && parsed.title.trim()
        ? parsed.title.trim().slice(0, 120)
        : (note?.trim() || raw.slice(0, 60));
    const typeStr = typeof parsed.type === "string" ? parsed.type : "";
    const type: PublicType = isPublicTypeStr(typeStr)
      ? (typeStr as PublicType)
      : inferTypeLocally(raw);
    const summary =
      typeof parsed.summary === "string" && parsed.summary.trim()
        ? parsed.summary.trim().slice(0, 400)
        : null;
    // Normalize tags: lowercase + trim, so "Пароль" and "пароль" collapse.
    const tags = stringArray(parsed.tags)
      .map((t) => t.toLowerCase().trim())
      .filter(Boolean)
      .slice(0, 8);
    const keywords = stringArray(parsed.keywords).slice(0, 12);
    return { title, type, summary, tags, keywords };
  }

  // Fallback (LLM unavailable / unparseable)
  return {
    title: note?.trim() || raw.slice(0, 60),
    type: inferTypeLocally(raw),
    summary: null,
    tags: [],
    keywords: [],
  };
}

function isPublicTypeStr(s: string): boolean {
  return [
    "instruction",
    "command",
    "code",
    "link",
    "config",
    "note",
    "contact",
    "snippet",
  ].includes(s);
}

function stringArray(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v
    .map((x) => (typeof x === "string" ? x.trim() : ""))
    .filter((x) => x.length > 0);
}

// --- classify sensitive from description ONLY ---------------------------
const CLASSIFY_SENS_SYSTEM =
  (type: SensitiveType) =>
    "Ти — асистент-класифікатор. Користувач зберігає ЧУТЛИВІ дані (тип: " +
    type +
    "). Сам секрет тобі НЕ передається з міркувань безпеки — не проси його і не вигадуй. " +
    "Ось короткий опис від користувача. Згенеруй лише метадані. " +
    "Поверни ТІЛЬКИ JSON без markdown.";

interface SensMeta {
  title: string;
  tags: string[];
  keywords: string[];
}

/**
 * Only call when sensitive AND a non-empty `note` exists. We re-run the
 * detector on `note` defensively — if the note ITSELF is sensitive (score
 * >= 5), we skip the LLM entirely and go fully local. The description still
 * becomes the title when it only mentions a secret and does not contain one.
 */
export async function classifySensitiveFromDescription(
  type: SensitiveType,
  note: string,
  existingTags?: string[],
  lang?: string
): Promise<SensMeta> {
  const noteCheck = detectSensitive(note);
  if (noteCheck.isSensitive) {
    // "password for the test mailbox" only names the secret: keep it as the
    // title, otherwise the note gets a generic one and cannot be found.
    return localSensitiveMetadata(type, isSafeSecretTitle(note) ? note : null, note);
  }

  const tagInstruction = existingTags && existingTags.length > 0
    ? "\n\nВАЖЛИВО про теги: ось існуючі теги: " +
      JSON.stringify(existingTags) +
      ". Перевикористай існуючі, які підходять; новий тег — лише якщо жоден не підходить. " +
      "Теги малою літерою."
    : "";

  const user =
    JSON.stringify({ type, description: note }) +
    tagInstruction +
    `\n\nGenerate title in ${langName(lang)}.` +
    "\n\nReturn ONLY JSON:\n" +
    '{ "title": string (<=60), ' +
    '"tags": string[] (2-4, prefer existing), "keywords": string[] (2-6) }';

  const resp = await chatOnce(CLASSIFY_SENS_SYSTEM(type), user);
  const parsed = parseJsonLoose<{
    title?: unknown;
    tags?: unknown;
    keywords?: unknown;
  }>(resp ?? "");

  if (parsed) {
    const title =
      typeof parsed.title === "string" && parsed.title.trim()
        ? parsed.title.trim().slice(0, 120)
        : deriveLocalTitle(type, note);
    // Normalize: lowercase + trim so duplicates collapse.
    const tags = stringArray(parsed.tags)
      .map((t) => t.toLowerCase().trim())
      .filter(Boolean)
      .slice(0, 6);
    const keywords = stringArray(parsed.keywords).slice(0, 8);
    if (tags.length === 0) tags.push("секрет", type);
    return { title, tags, keywords };
  }

  return localSensitiveMetadata(type, note, note);
}

// --- local-only sensitive metadata --------------------------------------
function todayStr(): string {
  return new Date().toISOString().slice(0, 10);
}

export function deriveLocalTitle(type: SensitiveType, note: string | null): string {
  if (note && note.trim()) return note.trim().slice(0, 60);
  return `Секрет · ${type} · ${todayStr()}`;
}

/**
 * Used when there is no description, or when the description itself is
 * sensitive. Pass `note` only if it may be stored in plaintext. Never calls the
 * LLM and never derives metadata from raw secret content.
 */
export function localSensitiveMetadata(
  type: SensitiveType,
  note: string | null,
  raw: string
): SensMeta {
  void raw;
  const title = deriveLocalTitle(type, note);
  const tags = ["секрет", type];
  // keywords: split note into lowercased words length>=4, dedup, up to 6.
  const base = (note ?? "").toLowerCase();
  const words = base
    .split(/[^a-zа-яїієґ0-9_]+/iu)
    .map((w) => w.trim())
    .filter((w) => w.length >= 4);
  const seen = new Set<string>(["секрет", type]);
  const keywords: string[] = ["секрет", type];
  for (const w of words) {
    if (!seen.has(w)) {
      seen.add(w);
      keywords.push(w);
      if (keywords.length >= 6) break;
    }
  }
  return { title, tags, keywords };
}

// --- semantic search -----------------------------------------------------
const SEARCH_SYSTEM =
  "Ти — пошуковий асистент особистого сховища нотаток. " +
  "Користувач задає запит природною мовою. Твоя задача — серед наданого індексу нотаток " +
  "знайти НАЙБІЛЬШ рЕЛЕВАНТНІ і вказати їх id. " +
  "ВАЖЛИВО: ти НЕ вигадуєш дані. Якщо серед нотаток немає потрібної інформації — " +
  "поверни порожній matches і коротко скажи що не знайдено. " +
  "Не наводь самі секрети у відповіді — лише вказуй що є.";

export interface SemanticMatch {
  id: string;
  reason: string;
}

export type SemanticSearchResult =
  | { ok: true; answer: string; matches: SemanticMatch[] }
  // "unavailable": no answer from the model; "bad-answer": not the asked JSON.
  | { ok: false; error: "unavailable" | "bad-answer" };

/**
 * Run a semantic search over the vault. The LLM receives the user's natural-
 * language query plus a pre-masked search index (sensitive notes have their
 * summary/description stripped by `notes.ts` before reaching this function).
 *
 * The LLM is told to only return ids that exist in the provided index; we
 * additionally validate any returned ids against `index` to drop hallucinated
 * matches.
 *
 * Never throws. A failed call is reported as `ok: false`, so that it is not
 * mistaken for "nothing found".
 *
 * @param query Natural-language search query.
 * @param index Pre-masked search index built by `notes.ts`.
 */
export async function semanticSearch(
  query: string,
  index: SearchIndexItem[],
  lang?: string
): Promise<SemanticSearchResult> {
  // Cap index size. If too large, trim each item to {id,type,title,tags}.
  let indexToSend: ReadonlyArray<SearchIndexItem | Record<string, unknown>> = index;
  if (index.length > 200) {
    indexToSend = index.map((i) => ({
      id: i.id,
      type: i.type,
      title: i.title,
      tags: i.tags,
    }));
  }

  const user =
    JSON.stringify({ query, index: indexToSend }) +
    `\n\nAnswer in ${langName(lang)}.` +
    "\n\nReturn ONLY JSON:\n" +
    '{ "answer": string (short answer: what was found / not found), ' +
    '"matches": [{ "id": string, "reason": string }] }';

  const resp = await chatOnce(SEARCH_SYSTEM, user);
  if (resp === null) return { ok: false, error: "unavailable" };

  const parsed = parseJsonLoose<{ answer?: unknown; matches?: unknown }>(resp);
  // Small models may leave `matches` out when they found nothing.
  const rawMatches = Array.isArray(parsed?.matches) ? parsed.matches : null;
  if (!parsed || (!rawMatches && typeof parsed.answer !== "string")) {
    return { ok: false, error: "bad-answer" };
  }

  const validIds = new Set(index.map((i) => i.id));
  const matches: SemanticMatch[] = [];
  for (const m of rawMatches ?? []) {
    if (!m || typeof m !== "object") continue;
    const { id, reason } = m as { id?: unknown; reason?: unknown };
    // Drop hallucinated and repeated ids.
    if (typeof id !== "string" || !validIds.delete(id)) continue;
    matches.push({
      id,
      reason: typeof reason === "string" ? reason.trim().slice(0, 300) : "",
    });
    if (matches.length >= 10) break;
  }

  const answer =
    typeof parsed.answer === "string" ? parsed.answer.trim().slice(0, 800) : "";
  return { ok: true, answer, matches };
}
