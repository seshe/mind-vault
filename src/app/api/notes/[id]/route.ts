// Mind Vault — GET / PATCH / DELETE /api/notes/[id].

import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { deriveLocalTitle } from "@/lib/ai";
import { decrypt, encrypt, encryptInline } from "@/lib/crypto";
import { resolveNoteUpdate } from "@/lib/note-update";
import {
  invalidateCollectionsCache,
  invalidateTagsCache,
  readDescription,
  toDbNote,
} from "@/lib/notes";
import { isNoteType, type SensitiveType } from "@/lib/types";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

// ---------------------------------------------------------------------------
// GET /api/notes/[id] — full note (decrypted content for sensitive).
// ---------------------------------------------------------------------------
export async function GET(_req: Request, { params }: Params) {
  const { id } = await params;
  const row = await db.note.findUnique({
    where: { id },
    include: { collections: { select: { collectionId: true } } },
  });
  if (!row) {
    return NextResponse.json({ error: "Note not found" }, { status: 404 });
  }
  return NextResponse.json({ note: toDbNote(row) });
}

// ---------------------------------------------------------------------------
// PATCH /api/notes/[id]
// Body: partial { title?, description?, type?, tags?, keywords?, content? }
// ---------------------------------------------------------------------------
export async function PATCH(req: Request, { params }: Params) {
  const { id } = await params;
  const existing = await db.note.findUnique({ where: { id } });
  if (!existing) {
    return NextResponse.json({ error: "Note not found" }, { status: 404 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  const b = body as Record<string, unknown>;

  if (typeof b.content === "string" && !b.content.trim()) {
    // Translation key, shown by the UI in the user's language.
    return NextResponse.json({ error: "capture.emptyError" }, { status: 400 });
  }

  const data: {
    title?: string;
    description?: string | null;
    type?: string;
    tags?: string;
    keywords?: string;
    content?: string;
    contentIv?: string | null;
    isSensitive?: boolean;
    reason?: string | null;
    summary?: string | null;
  } = {};

  if (typeof b.title === "string" && b.title.trim()) {
    data.title = b.title.trim().slice(0, 300);
  }
  if (b.description === null || typeof b.description === "string") {
    data.description =
      typeof b.description === "string" ? b.description.trim() || null : null;
  }
  if (typeof b.type === "string" && b.type.trim()) {
    const requestedType = b.type.trim();
    if (!isNoteType(requestedType)) {
      return NextResponse.json({ error: "Invalid note type" }, { status: 400 });
    }
    data.type = requestedType;
  }

  if (Array.isArray(b.tags)) {
    const tags = (b.tags as unknown[])
      .map((t) => (typeof t === "string" ? t.trim() : ""))
      .filter((t) => t.length > 0);
    data.tags = JSON.stringify(tags);
  }
  if (Array.isArray(b.keywords)) {
    const kws = (b.keywords as unknown[])
      .map((t) => (typeof t === "string" ? t.trim() : ""))
      .filter((t) => t.length > 0);
    data.keywords = JSON.stringify(kws);
  }

  // Work on plaintext, then encrypt whatever the resolved note requires.
  let currentContent = existing.content;
  let currentDescription = existing.description;
  if (existing.isSensitive) {
    try {
      if (!existing.contentIv) throw new Error("missing IV");
      currentContent = decrypt(existing.content, existing.contentIv);
      currentDescription = readDescription(existing);
    } catch (err) {
      console.error("[mindvault] note decrypt failed:", err);
      return NextResponse.json(
        { error: "Unable to decrypt the note with the configured MINDVAULT_KEY" },
        { status: 500 }
      );
    }
  }

  const next = resolveNoteUpdate(
    {
      type: existing.type,
      isSensitive: existing.isSensitive,
      content: currentContent,
      description: currentDescription,
    },
    {
      type: data.type,
      content: typeof b.content === "string" ? b.content : undefined,
      description: data.description,
    }
  );

  data.type = next.type;
  data.isSensitive = next.isSensitive;
  if (next.isSensitive) {
    const enc = encrypt(next.content);
    data.content = enc.content;
    data.contentIv = enc.iv;
    data.description = next.description ? encryptInline(next.description) : null;
  } else {
    data.content = next.content;
    data.contentIv = null;
    data.description = next.description;
    data.reason = null;
  }

  if (next.promoted) {
    data.reason =
      next.detectedReason ??
      `позначено як секрет при редагуванні (тип: ${next.type})`;
    // Metadata generated while the note was public may quote the secret.
    data.summary = null;
    data.keywords = "[]";
    const title = data.title ?? existing.title;
    if (title.trim() === currentContent.slice(0, 60).trim()) {
      data.title = deriveLocalTitle(next.type as SensitiveType, null);
    }
  }

  const updated = await db.note.update({
    where: { id },
    data,
    include: { collections: { select: { collectionId: true } } },
  });
  // If tags may have changed, invalidate the tag cache.
  if (data.tags !== undefined) invalidateTagsCache();
  return NextResponse.json({ note: toDbNote(updated) });
}

// ---------------------------------------------------------------------------
// DELETE /api/notes/[id]
// ---------------------------------------------------------------------------
export async function DELETE(_req: Request, { params }: Params) {
  const { id } = await params;
  const existing = await db.note.findUnique({ where: { id } });
  if (!existing) {
    return NextResponse.json({ error: "Note not found" }, { status: 404 });
  }
  await db.note.delete({ where: { id } });
  invalidateTagsCache();
  invalidateCollectionsCache(); // note counts changed
  return NextResponse.json({ ok: true });
}
