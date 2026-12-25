// Mind Vault — POST /api/notes (create) + GET /api/notes (list).

import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { detectSensitive } from "@/lib/classifier";
import { classifyNonSensitive, classifySensitiveFromDescription, localSensitiveMetadata } from "@/lib/ai";
import { encrypt, encryptInline } from "@/lib/crypto";
import { buildCreateInput, getExistingTagNames, invalidateTagsCache, readListDescription, toDbNote, toListNote } from "@/lib/notes";
import { isPublicType, isSensitiveType } from "@/lib/types";

export const dynamic = "force-dynamic";

// ---------------------------------------------------------------------------
// POST /api/notes — create
// Body: { raw: string; note?: string | null; forceType?: string | null }
// ---------------------------------------------------------------------------
export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const raw = typeof (body as { raw?: unknown })?.raw === "string"
    ? ((body as { raw: string }).raw)
    : "";
  const noteVal = (body as { note?: unknown })?.note;
  const note = typeof noteVal === "string" ? noteVal : null;
  const forceTypeVal = (body as { forceType?: unknown })?.forceType;
  const forceType =
    typeof forceTypeVal === "string" && forceTypeVal.trim()
      ? forceTypeVal.trim()
      : null;
  const langVal = (body as { lang?: unknown })?.lang;
  const lang = typeof langVal === "string" ? langVal : "en";

  const rawTrim = raw.trim();
  if (!rawTrim) {
    return NextResponse.json({ error: "`raw` is required" }, { status: 400 });
  }
  // P4: cap input size to protect the LLM path and the DB. 100 KB is far more
  // than any reasonable note/instruction/credential while preventing abuse.
  const MAX_RAW = 100_000;
  const MAX_NOTE = 2_000;
  if (rawTrim.length > MAX_RAW) {
    return NextResponse.json(
      { error: `Вміст задовгий (${rawTrim.length} символів). Максимум ${MAX_RAW}.` },
      { status: 413 }
    );
  }

  const trimmedNote = note && note.trim() ? note.trim() : null;
  if (trimmedNote && trimmedNote.length > MAX_NOTE) {
    return NextResponse.json(
      { error: `Опис задовгий. Максимум ${MAX_NOTE} символів.` },
      { status: 413 }
    );
  }

  // 1. LOCAL sensitive detection (always runs; gates the LLM).
  const detection = detectSensitive(rawTrim, trimmedNote);

  // 2. Resolve final sensitivity + type.
  const forceIsSensitive = forceType ? isSensitiveType(forceType) : false;
  const isSensitive = detection.isSensitive || forceIsSensitive;

  // Choose the sensitive type to record.
  let type: string;
  if (isSensitive) {
    if (forceType && isSensitiveType(forceType)) {
      type = forceType;
    } else {
      type = detection.type;
    }
  } else {
    type = "note"; // placeholder; resolved below (LLM or local inference)
  }

  let title: string;
  let summary: string | null;
  let tags: string[];
  let keywords: string[];
  let content: string;
  let contentIv: string | null;
  // P1+P2: reason is only meaningful for sensitive notes. For non-sensitive
  // notes we store null (not "no sensitive signals" clutter). When the user
  // forced a sensitive type but the detector found nothing, record that the
  // sensitivity came from the user's explicit choice — not a misleading
  // "no sensitive signals" while isSensitive=true.
  let reason: string | null;
  if (!isSensitive) {
    reason = null;
  } else if (detection.isSensitive) {
    reason = detection.reason;
  } else {
    // Sensitive only because the user forced the type.
    reason = `позначено як секрет користувачем (тип: ${forceType})`;
  }

  if (isSensitive) {
    // 3a. Sensitive path — encrypt at rest; never send raw to the LLM.
    const enc = encrypt(rawTrim);
    content = enc.content;
    contentIv = enc.iv;
    summary = null;

    const sensitiveType = type as
      | "password"
      | "api_key"
      | "token"
      | "private_key"
      | "credential"
      | "secret";

    // Fetch existing tags ONCE (before either LLM path) so the classifier can
    // reuse them instead of spawning duplicates. Cached server-side.
    const existingTags = await getExistingTagNames(60);

    if (trimmedNote) {
      // Defensively re-check the note itself; classifySensitiveFromDescription
      // will fall back to local metadata if the note is itself sensitive.
      try {
        const meta = await classifySensitiveFromDescription(
          sensitiveType,
          trimmedNote,
          existingTags,
          lang
        );
        title = meta.title;
        tags = meta.tags;
        keywords = meta.keywords;
      } catch (err) {
        console.warn("[mindvault] sensitive LLM meta failed:", err);
        const meta = localSensitiveMetadata(sensitiveType, trimmedNote, rawTrim);
        title = meta.title;
        tags = meta.tags;
        keywords = meta.keywords;
      }
    } else {
      const meta = localSensitiveMetadata(sensitiveType, null, rawTrim);
      title = meta.title;
      tags = meta.tags;
      keywords = meta.keywords;
    }
  } else {
    // 3b. Non-sensitive path — plaintext at rest; LLM classifies.
    content = rawTrim;
    contentIv = null;

    // If forceType is a valid public type, pass it as a hint.
    const hint =
      forceType && isPublicType(forceType) ? forceType : null;

    // Fetch existing tags for dedup (cached).
    const existingTags = await getExistingTagNames(60);

    let llm;
    try {
      llm = await classifyNonSensitive(rawTrim, trimmedNote, hint, existingTags, lang);
    } catch (err) {
      console.warn("[mindvault] non-sensitive LLM classify failed:", err);
      llm = null;
    }

    if (llm) {
      title = llm.title;
      type = llm.type;
      summary = llm.summary;
      tags = llm.tags;
      keywords = llm.keywords;
    } else {
      // Should not normally happen (classifyNonSensitive has its own
      // fallback) but guard anyway.
      title = trimmedNote ?? rawTrim.slice(0, 60);
      type = "note";
      summary = null;
      tags = [];
      keywords = [];
    }

    // If user forced a public type, respect it.
    if (forceType && isPublicType(forceType)) {
      type = forceType;
    }
  }

  // 4. Persist.
  const created = await db.note.create({
    data: buildCreateInput({
      title,
      content,
      contentIv,
      description:
        isSensitive && trimmedNote ? encryptInline(trimmedNote) : trimmedNote,
      type,
      summary,
      tags,
      keywords,
      isSensitive,
      reason,
    }),
  });

  console.log(
    `[mindvault] created note id=${created.id} type=${created.type} sensitive=${created.isSensitive} reason="${created.reason ?? ""}"`
  );

  // Tags changed → invalidate the tag cache so the next /api/tags call
  // reflects the new tag set, and the next classification sees the new tags.
  invalidateTagsCache();

  return NextResponse.json({ note: toDbNote(created) });
}

// ---------------------------------------------------------------------------
// GET /api/notes — list with filters + pagination
// Query: q (substring), type (exact), tag (exact), sensitive (true|false),
//        collection (collection ID — filters to notes in that collection),
//        limit (default 20, max 100), offset (default 0)
// Returns: { notes, total, hasMore }
// ---------------------------------------------------------------------------
export async function GET(req: Request) {
  const url = new URL(req.url);
  const q = url.searchParams.get("q")?.trim().toLowerCase() ?? "";
  const type = url.searchParams.get("type")?.trim() || null;
  const tag = url.searchParams.get("tag")?.trim() || null;
  const sensitiveParam = url.searchParams.get("sensitive");
  const collectionId = url.searchParams.get("collection")?.trim() || null;

  // Pagination params.
  const limitRaw = parseInt(url.searchParams.get("limit") ?? "20", 10);
  const offsetRaw = parseInt(url.searchParams.get("offset") ?? "0", 10);
  const limit = Math.max(1, Math.min(100, isNaN(limitRaw) ? 20 : limitRaw));
  const offset = Math.max(0, isNaN(offsetRaw) ? 0 : offsetRaw);

  // Build Prisma where for type / isSensitive / collection (indexed).
  const where: {
    type?: string;
    isSensitive?: boolean;
    collections?: { some: { collectionId: string } };
  } = {};
  if (type) where.type = type;
  if (sensitiveParam === "true") where.isSensitive = true;
  else if (sensitiveParam === "false") where.isSensitive = false;
  if (collectionId) where.collections = { some: { collectionId } };

  const rows = await db.note.findMany({
    where,
    orderBy: { createdAt: "desc" },
    include: { collections: { select: { collectionId: true } } },
  });

  // Filter by `q` (substring across title/description/summary/tags/keywords,
  // case-insensitive) and by `tag` (exact, case-insensitive) in JS.
  const filtered = rows.filter((row) => {
    if (tag) {
      const tags = JSON.parse(row.tags || "[]") as unknown;
      const tagList = Array.isArray(tags)
        ? tags.map((t) => String(t).toLowerCase())
        : [];
      if (!tagList.includes(tag.toLowerCase())) return false;
    }
    if (q) {
      const hay = [
        row.title,
        readListDescription(row) ?? "",
        row.summary ?? "",
        row.tags,
        row.keywords,
        row.type,
      ]
        .join(" ")
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const total = filtered.length;
  const page = filtered.slice(offset, offset + limit);
  const hasMore = offset + limit < total;

  return NextResponse.json({
    notes: page.map(toListNote),
    total,
    hasMore,
  });
}
