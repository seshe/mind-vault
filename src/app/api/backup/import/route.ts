// POST /api/backup/import → restore notes and collections from a JSON backup.
//
// Accepts the files produced by GET /api/backup/export (versions 1 and 2).
// The import only adds: notes already in the vault are left as they are, so
// importing the same file twice changes nothing. Notes keep their ids.
//
// Encrypted content is stored verbatim, so it must have been encrypted with
// the MINDVAULT_KEY of this machine; other sensitive notes are not imported.
//
// All rows are written in one transaction: a failed import leaves no partial
// data behind.
//
// Returns { imported, skipped, duplicates, wrongKey, collections }.

import { NextResponse } from "next/server";
import { parseBackup, planImport, type BackupNoteRow } from "@/lib/backup";
import { decrypt, decryptInline, sealInline } from "@/lib/crypto";
import { db } from "@/lib/db";
import { invalidateCollectionsCache, invalidateTagsCache } from "@/lib/notes";

export const dynamic = "force-dynamic";

function canDecrypt(note: BackupNoteRow): boolean {
  try {
    decrypt(note.content, note.contentIv ?? "");
    if (note.description) decryptInline(note.description);
    return true;
  } catch {
    return false;
  }
}

export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const backup = parseBackup(body);
  if (!backup) {
    return NextResponse.json(
      { error: "Поле 'notes' має бути масивом" },
      { status: 400 }
    );
  }

  const [notes, collections] = await Promise.all([
    db.note.findMany({ select: { id: true, title: true, createdAt: true } }),
    db.collection.findMany({ select: { id: true, name: true, position: true } }),
  ]);
  const plan = planImport(backup, { notes, collections }, canDecrypt);
  const firstPosition = Math.max(-1, ...collections.map((c) => c.position)) + 1;
  const now = new Date();

  try {
    await db.$transaction([
      ...plan.newCollections.map((c, i) =>
        db.collection.create({
          data: { id: c.id, name: c.name, position: firstPosition + i },
        })
      ),
      ...plan.newNotes.map(({ id, collectionIds, ...note }) =>
        db.note.create({
          data: {
            ...note,
            ...(id ? { id } : {}),
            description: note.isSensitive
              ? sealInline(note.description)
              : note.description,
            createdAt: note.createdAt ?? now,
            updatedAt: note.updatedAt ?? now,
            collections: {
              create: collectionIds.map((collectionId) => ({ collectionId })),
            },
          },
        })
      ),
    ]);
  } catch (err) {
    console.error("[mindvault] import failed, nothing was written:", err);
    return NextResponse.json({ error: "backup.importError" }, { status: 500 });
  }

  invalidateTagsCache();
  invalidateCollectionsCache();

  return NextResponse.json({
    imported: plan.newNotes.length,
    skipped: backup.invalid,
    duplicates: plan.duplicates,
    wrongKey: plan.wrongKey,
    collections: plan.newCollections.length,
  });
}
