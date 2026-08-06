// POST   /api/collections/[id]/notes      → add a note to a collection
//        Body: { noteId: string }
// DELETE /api/collections/[id]/notes/[noteId] → remove a note from a collection

import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { invalidateCollectionsCache } from "@/lib/notes";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** Add a note to a collection (idempotent — re-adding is a no-op). */
export async function POST(req: Request, { params }: Params) {
  const { id } = await params;
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const noteId = typeof (body as { noteId?: unknown })?.noteId === "string"
    ? (body as { noteId: string }).noteId
    : "";
  if (!noteId) {
    return NextResponse.json({ error: "noteId is required" }, { status: 400 });
  }

  // Verify both exist.
  const [col, note] = await Promise.all([
    db.collection.findUnique({ where: { id } }),
    db.note.findUnique({ where: { id: noteId } }),
  ]);
  if (!col) return NextResponse.json({ error: "Collection not found" }, { status: 404 });
  if (!note) return NextResponse.json({ error: "Note not found" }, { status: 404 });

  // upsert — idempotent.
  await db.noteCollection.upsert({
    where: { noteId_collectionId: { noteId, collectionId: id } },
    create: { noteId, collectionId: id },
    update: {},
  });
  invalidateCollectionsCache();

  return NextResponse.json({ ok: true });
}
