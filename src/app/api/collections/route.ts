// GET  /api/collections  → list all collections with note counts
// POST /api/collections  → create a new collection

import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import {
  getAllCollections,
  invalidateCollectionsCache,
} from "@/lib/notes";

export const dynamic = "force-dynamic";

export async function GET() {
  const cols = await getAllCollections();
  return NextResponse.json({ collections: cols });
}

export async function POST(req: Request) {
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
  if (name.length > 60) {
    return NextResponse.json({ error: "name too long (max 60)" }, { status: 400 });
  }

  // position = current max + 1 (so new collections appear last).
  const maxPos = await db.collection.aggregate({ _max: { position: true } });
  const position = (maxPos._max.position ?? -1) + 1;

  const created = await db.collection.create({
    data: { name: name.slice(0, 60), position },
  });
  invalidateCollectionsCache();

  return NextResponse.json({
    collection: {
      id: created.id,
      name: created.name,
      position: created.position,
      noteCount: 0,
      createdAt: created.createdAt.toISOString(),
      updatedAt: created.updatedAt.toISOString(),
    },
  });
}
