// Mind Vault — POST /api/notes/search (AI semantic search).
//
// The LLM only ever sees a pre-masked index (sensitive summary/description
// already stripped to null by `toSearchIndexItem`). Search results return
// list-safe note shapes, so sensitive plaintext is not included in the response.

import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { semanticSearch, type SemanticMatch } from "@/lib/ai";
import { toListNote, toSearchIndexItem } from "@/lib/notes";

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

  // Fetch all notes ordered newest first, with collection associations.
  const rows = await db.note.findMany({
    orderBy: { createdAt: "desc" },
    include: { collections: { select: { collectionId: true } } },
  });

  // P3: short-circuit when there's nothing to search — don't burn an LLM call
  // on an empty index.
  if (rows.length === 0) {
    return NextResponse.json({
      answer: "У сховищі ще немає нотаток. Спочатку збережіть хоча б одну.",
      matches: [],
    });
  }

  // Build LLM-safe index (sensitive summary/description stripped to null).
  const index = rows.map(toSearchIndexItem);

  // Ask the LLM which ids match.
  const { answer, matches } = await semanticSearch(query, index, lang);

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
