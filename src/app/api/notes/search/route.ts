// Mind Vault — POST /api/notes/search (AI semantic search).
//
// The LLM only ever sees a pre-masked index (sensitive summary/description
// already stripped to null by `toSearchIndexItem`). Search results return
// list-safe note shapes, so sensitive plaintext is not included in the response.

import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { semanticSearch, type SemanticMatch } from "@/lib/ai";
import { buildNoteWhere, hasTag } from "@/lib/note-query";
import { parseTags, toListNote, toSearchIndexItem } from "@/lib/notes";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const queryVal = (body as { query?: unknown })?.query;
  const query = typeof queryVal === "string" ? queryVal.trim() : "";
  if (!query) {
    return NextResponse.json({ error: "`query` is required" }, { status: 400 });
  }
  const langVal = (body as { lang?: unknown })?.lang;
  const lang = typeof langVal === "string" ? langVal : "en";

  // The same filters as in the note list: type, tag and collection.
  const filters = body as { type?: unknown; tag?: unknown; collectionId?: unknown };
  const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const tag = text(filters.tag);

  const found = await db.note.findMany({
    where: buildNoteWhere({
      type: text(filters.type),
      collectionId: text(filters.collectionId),
    }),
    orderBy: { createdAt: "desc" },
    include: { collections: { select: { collectionId: true } } },
  });

  const rows = tag ? found.filter((r) => hasTag(parseTags(r.tags), tag)) : found;

  // P3: short-circuit when there's nothing to search — don't burn an LLM call
  // on an empty index.
  if (rows.length === 0) {
    return NextResponse.json({ answer: "", matches: [] });
  }

  // Build LLM-safe index (sensitive summary/description stripped to null).
  const index = rows.map(toSearchIndexItem);

  // Ask the LLM which ids match.
  const result = await semanticSearch(query, index, lang);
  if (!result.ok) {
    // Translation keys, shown by the UI in the user's language.
    const error = result.error === "unavailable" ? "llm.testFail" : "list.aiBadAnswer";
    return NextResponse.json({ error }, { status: 502 });
  }
  const { answer, matches } = result;

  // Cap matches to 10.
  const topMatches: SemanticMatch[] = matches.slice(0, 10);

  // Hydrate each match with the list-safe note shape. Sensitive content stays
  // masked until the user explicitly opens or copies the individual note.
  const byId = new Map(rows.map((r) => [r.id, r]));
  const resultMatches: Array<{ note: ReturnType<typeof toListNote>; reason: string }> = [];
  for (const m of topMatches) {
    const row = byId.get(m.id);
    if (!row) continue;
    resultMatches.push({ note: toListNote(row), reason: m.reason });
  }

  return NextResponse.json({ answer, matches: resultMatches });
}
