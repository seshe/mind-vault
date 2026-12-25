// POST /api/backup/import → restore notes from a JSON backup.
//
// Accepts the format produced by GET /api/backup/export:
//   { version: 1, notes: [...] }
//
// Notes are inserted with FRESH ids (cuid) to avoid collisions with existing
// notes. Encrypted content (content + contentIv) is preserved verbatim —
// sensitive notes will decrypt correctly only if this machine uses the same
// MINDVAULT_KEY as the one that exported them.
//
// Returns { imported: number, skipped: number }.

import { NextResponse } from "next/server";
import { sealInline } from "@/lib/crypto";
import { db } from "@/lib/db";
import { isNoteType, isSensitiveType } from "@/lib/types";
import { invalidateCollectionsCache, invalidateTagsCache } from "@/lib/notes";

export const dynamic = "force-dynamic";

interface BackupNote {
  title?: unknown;
  content?: unknown;
  contentIv?: unknown;
  description?: unknown;
  type?: unknown;
  summary?: unknown;
  tags?: unknown;
  keywords?: unknown;
  isSensitive?: unknown;
  reason?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
}

interface BackupPayload {
  version?: unknown;
  notes?: unknown;
}

export async function POST(req: Request) {
  let body: BackupPayload;
  try {
    body = (await req.json()) as BackupPayload;
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const notesRaw = body.notes;
  if (!Array.isArray(notesRaw)) {
    return NextResponse.json(
      { error: "Поле 'notes' має бути масивом" },
      { status: 400 }
    );
  }

  let imported = 0;
  let skipped = 0;

  for (const item of notesRaw) {
    if (!item || typeof item !== "object") {
      skipped++;
      continue;
    }
    const n = item as BackupNote;

    // Required fields with validation.
    const title = typeof n.title === "string" ? n.title : null;
    const content = typeof n.content === "string" ? n.content : null;
    if (!title || !content) {
      skipped++;
      continue;
    }

    const typeStr = typeof n.type === "string" ? n.type : "note";
    let type = isNoteType(typeStr) ? typeStr : "note";
    const isSensitive = n.isSensitive === true || isSensitiveType(type);
    if (isSensitive && !isSensitiveType(type)) type = "secret";

    // Sensitive rows must carry the IV produced by AES-GCM encryption.
    const contentIv =
      isSensitive && typeof n.contentIv === "string" && n.contentIv.trim()
        ? n.contentIv.trim()
        : null;
    if (isSensitive && !contentIv) {
      skipped++;
      continue;
    }

    const description =
      typeof n.description === "string" ? n.description : null;
    const summary = typeof n.summary === "string" ? n.summary : null;
    const reason = typeof n.reason === "string" ? n.reason : null;

    // tags / keywords are stored as JSON strings in the DB. Accept either a
    // JSON string or an array (coerce to string).
    const tags =
      typeof n.tags === "string"
        ? n.tags
        : Array.isArray(n.tags)
          ? JSON.stringify(n.tags)
          : "[]";
    const keywords =
      typeof n.keywords === "string"
        ? n.keywords
        : Array.isArray(n.keywords)
          ? JSON.stringify(n.keywords)
          : "[]";

    // Parse dates; fall back to now() if invalid.
    const parseDate = (v: unknown): Date => {
      if (typeof v === "string") {
        const d = new Date(v);
        if (!isNaN(d.getTime())) return d;
      }
      return new Date();
    };
    const createdAt = parseDate(n.createdAt);
    const updatedAt = parseDate(n.updatedAt);

    try {
      await db.note.create({
        data: {
          title: title.slice(0, 300),
          content,
          contentIv,
          description: isSensitive ? sealInline(description) : description,
          type,
          summary,
          tags,
          keywords,
          isSensitive,
          reason,
          createdAt,
          updatedAt,
        },
      });
      imported++;
    } catch (err) {
      console.warn("[mindvault] import: failed to insert note:", err);
      skipped++;
    }
  }

  if (imported > 0) {
    invalidateTagsCache();
    invalidateCollectionsCache();
  }

  return NextResponse.json({ imported, skipped });
}
