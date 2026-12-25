// PATCH  /api/collections/[id]  → rename a collection
// DELETE /api/collections/[id]  → delete a collection (notes are NOT deleted,
//                                 just the association is removed via cascade)

import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { invalidateCollectionsCache } from "@/lib/notes";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

export async function PATCH(req: Request, { params }: Params) {
  const { id } = await params;
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const name = typeof (body as { name?: unknown })?.name === "string"
    ? (body as { name: string }).name.trim()
    : "";
  if (!name) {
    return NextResponse.json({ error: "name is required" }, { status: 400 });
  }

  const existing = await db.collection.findUnique({ where: { id } });
  if (!existing) {
    return NextResponse.json({ error: "Collection not found" }, { status: 404 });
  }

  const updated = await db.collection.update({
    where: { id },
    data: { name: name.slice(0, 60) },
    include: { _count: { select: { notes: true } } },
  });
  invalidateCollectionsCache();

  return NextResponse.json({
    collection: {
      id: updated.id,
      name: updated.name,
      position: updated.position,
      noteCount: updated._count.notes,
      createdAt: updated.createdAt.toISOString(),
      updatedAt: updated.updatedAt.toISOString(),
    },
  });
}

export async function DELETE(_req: Request, { params }: Params) {
  const { id } = await params;
  const existing = await db.collection.findUnique({ where: { id } });
  if (!existing) {
    return NextResponse.json({ error: "Collection not found" }, { status: 404 });
  }
  await db.collection.delete({ where: { id } });
  invalidateCollectionsCache();
  return NextResponse.json({ ok: true });
}
