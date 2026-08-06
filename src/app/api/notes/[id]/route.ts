// Mind Vault — GET / PATCH / DELETE /api/notes/[id].

import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { encrypt } from "@/lib/crypto";
import { invalidateTagsCache, toDbNote } from "@/lib/notes";
import { isNoteType, isSensitiveType } from "@/lib/types";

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

  // Determine effective sensitivity after the patch.
  const typeWasPatched = typeof data.type === "string";
  const newType = typeWasPatched ? data.type as string : existing.type;
  const effectiveSensitive = typeWasPatched
    ? isSensitiveType(newType)
    : existing.isSensitive;

  // Handle content update + (re-)encryption logic.
  if (typeof b.content === "string") {
    const newContent = b.content;
    if (effectiveSensitive) {
      const enc = encrypt(newContent);
      data.content = enc.content;
      data.contentIv = enc.iv;
      data.isSensitive = true;
    } else {
      data.content = newContent;
      data.contentIv = null;
      data.isSensitive = false;
    }
  } else if (
    // Type changed TO sensitive but content wasn't provided: re-encrypt the
    // existing plaintext-in-memory content.
    isSensitiveType(newType) &&
    !existing.isSensitive &&
    !existing.contentIv
  ) {
    const enc = encrypt(existing.content);
    data.content = enc.content;
    data.contentIv = enc.iv;
    data.isSensitive = true;
  }

  // Keep isSensitive flag in sync with the type when only type changed.
  if (data.type && data.content === undefined && data.contentIv === undefined) {
    if (isSensitiveType(newType) && !existing.isSensitive) {
      // Promote to sensitive: encrypt existing content.
      const enc = encrypt(existing.content);
      data.content = enc.content;
      data.contentIv = enc.iv;
      data.isSensitive = true;
    } else if (!isSensitiveType(newType) && existing.isSensitive) {
      // Demote from sensitive: we cannot recover plaintext here without
      // decrypting. Decrypt first, then store plaintext.
      // (existing.content is ciphertext + existing.contentIv is the iv.)
      try {
        // Lazy import: `decrypt` is only needed on this rare demote path.
        const { decrypt } = await import("@/lib/crypto");
        if (existing.contentIv) {
          const plain = decrypt(existing.content, existing.contentIv);
          data.content = plain;
          data.contentIv = null;
          data.isSensitive = false;
        }
      } catch (err) {
        console.error("[mindvault] demotion decrypt failed:", err);
        return NextResponse.json(
          { error: "Unable to decrypt the note with the configured MINDVAULT_KEY" },
          { status: 500 }
        );
      }
    }
  }

  // Reconcile `reason` with the final effective sensitivity so the dialog's
  // "Чому позначено як секрет" section is always accurate after a PATCH:
  //   - Promoted to sensitive (was public)   → reason = "позначено при редагуванні"
  //   - Demoted from sensitive (now public)  → reason = null
  //   - Already sensitive, content re-encrypted → keep existing reason
  //   - Already sensitive, demoted then re-promoted → set fresh reason
  const finalSensitive = data.isSensitive ?? existing.isSensitive;
  if (finalSensitive) {
    const wasSensitiveBefore = existing.isSensitive;
    if (!wasSensitiveBefore) {
      // This PATCH promoted the note to sensitive.
      data.reason = `позначено як секрет при редагуванні (тип: ${newType})`;
    }
    // else: already sensitive → keep existing reason (don't overwrite).
  } else {
    // Not sensitive → reason must be null (no "why secret" to explain).
    if (existing.isSensitive || existing.reason) {
      data.reason = null;
    }
  }

  const updated = await db.note.update({ where: { id }, data });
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
  return NextResponse.json({ ok: true });
}
