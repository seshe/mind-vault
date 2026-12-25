// GET /api/backup/export → download all notes as JSON.
//
// The export preserves the DB rows verbatim, including `content` (which is
// AES-256-GCM ciphertext for sensitive notes) and `contentIv`. This means:
//   • The export file is safe to store on disk — secrets stay encrypted.
//   • To restore on another machine, that machine must use the SAME
//     MINDVAULT_KEY (otherwise sensitive notes won't decrypt).
//
// Format: { version: 1, exportedAt: ISO, notes: Note[] }

import { NextResponse } from "next/server";
import { sealInline } from "@/lib/crypto";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET() {
  const rows = await db.note.findMany({ orderBy: { createdAt: "desc" } });

  const payload = {
    version: 1,
    exportedAt: new Date().toISOString(),
    noteCount: rows.length,
    notes: rows.map((r) => ({
      id: r.id,
      title: r.title,
      content: r.content, // encrypted (base64) for sensitive; plaintext otherwise
      contentIv: r.contentIv,
      // Older rows may still hold a plaintext description; never export it.
      description: r.isSensitive ? sealInline(r.description) : r.description,
      type: r.type,
      summary: r.summary,
      tags: r.tags, // JSON string in DB; keep as-is
      keywords: r.keywords,
      isSensitive: r.isSensitive,
      reason: r.reason,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    })),
  };

  // Trigger a browser download with a descriptive filename.
  const filename = `mindvault-backup-${new Date().toISOString().slice(0, 10)}.json`;
  return new NextResponse(JSON.stringify(payload, null, 2), {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
