// DELETE /api/collections/[id]/notes/[noteId] → remove a note from a collection

import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { invalidateCollectionsCache } from "@/lib/notes";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string; noteId: string }> };

export async function DELETE(_req: Request, { params }: Params) {
  const { id, noteId } = await params;
  try {
    await db.noteCollection.delete({
      where: { noteId_collectionId: { noteId, collectionId: id } },
    });
    invalidateCollectionsCache();
  } catch {
    // Already not in the collection — treat as success (idempotent).
  }
  return NextResponse.json({ ok: true });
}
