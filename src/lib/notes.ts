// Mind Vault — serialization helpers (DB row ↔ public JSON shapes).
//
// All Prisma rows for the Note model flow through these helpers before they
// reach the API boundary. They are responsible for:
//   - decrypting sensitive content (only for the FULL shape — list/search
//     never expose plaintext),
//   - parsing JSON-stringified tags/keywords,
//   - masking content previews for list items,
//   - building the LLM-safe search index (strips sensitive
//     summary/description to null so the LLM never sees them).

import type { Note as DbNote } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { detectSensitive } from "@/lib/classifier";
import { decrypt, decryptInline, maskValue } from "@/lib/crypto";
import type {
  Collection,
  FullNote,
  ListItemNote,
  NoteType,
  SearchIndexItem,
} from "@/lib/types";

/**
 * Parse a JSON-stringified tags/keywords column with `[]` fallback.
 * Tags are normalized to lowercase + trimmed so that "Magento" and "magento"
 * collapse into one — this prevents tag fragmentation when the LLM or user
 * types the same tag with different casing across notes.
 */
export function parseTags(s: string | null): string[] {
  if (!s) return [];
  try {
    const v = JSON.parse(s);
    if (Array.isArray(v)) {
      return v
        .map((x) => (typeof x === "string" ? x.trim().toLowerCase() : ""))
        .filter((x) => x.length > 0);
    }
    return [];
  } catch {
    return [];
  }
}

/**
 * Plaintext description of a row. Sensitive notes store it encrypted; rows
 * saved by older versions may still hold plaintext, which is returned as is.
 * @throws when the description cannot be decrypted with the current key.
 */
export function readDescription(
  row: Pick<DbNote, "description" | "isSensitive">
): string | null {
  if (!row.description) return null;
  return row.isSensitive ? decryptInline(row.description) : row.description;
}

/**
 * Description for lists and search. Never throws, so that one unreadable note
 * does not break the whole list, and hides a sensitive note's description when
 * it holds a secret value itself.
 */
export function readListDescription(
  row: Pick<DbNote, "id" | "description" | "isSensitive">
): string | null {
  try {
    const description = readDescription(row);
    if (!description || !row.isSensitive) return description;
    return detectSensitive(description).hasSecretValue ? null : description;
  } catch {
    console.warn(`[mindvault] cannot decrypt the description of note ${row.id}`);
    return null;
  }
}

/**
 * Convert a Prisma `Note` row into a `FullNote` (with decrypted plaintext
 * content for sensitive rows). Only call this when the caller is about to
 * surface a single note to the user (detail view, edit, AI search match) —
 * never use it for list endpoints, which should use `toListNote` instead.
 */
export function toDbNote(row: DbNote): FullNote {
  let content = row.content;
  if (row.isSensitive) {
    if (!row.contentIv) {
      throw new Error(`Sensitive note ${row.id} has no encryption IV`);
    }
    content = decrypt(row.content, row.contentIv);
  }
  return {
    id: row.id,
    title: row.title,
    content,
    description: readDescription(row),
    type: row.type as NoteType,
    summary: row.summary ?? null,
    tags: parseTags(row.tags),
    keywords: parseTags(row.keywords),
    isSensitive: row.isSensitive,
    reason: row.reason ?? null,
    collectionIds: parseCollectionIds(row),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * Convert a Prisma `Note` row into a `ListItemNote`. Never exposes raw
 * content: sensitive notes get a masked preview (`maskValue`), non-sensitive
 * notes get the first 160 characters with an ellipsis if truncated.
 */
export function toListNote(row: DbNote): ListItemNote {
  let contentPreview: string;
  if (row.isSensitive) {
    contentPreview = maskValue;
  } else {
    const slice = row.content.slice(0, 160);
    contentPreview = row.content.length > 160 ? slice + "…" : slice;
  }
  return {
    id: row.id,
    title: row.title,
    description: readListDescription(row),
    type: row.type as NoteType,
    summary: row.summary ?? null,
    tags: parseTags(row.tags),
    keywords: parseTags(row.keywords),
    isSensitive: row.isSensitive,
    reason: row.reason ?? null,
    contentPreview,
    collectionIds: parseCollectionIds(row),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * Convert a Prisma `Note` row into an LLM-safe `SearchIndexItem`. For
 * sensitive notes, `summary` and `description` are stripped to `null` BEFORE
 * the object leaves the server — the LLM never sees sensitive metadata.
 */
export function toSearchIndexItem(row: DbNote): SearchIndexItem {
  const sensitive = row.isSensitive;
  return {
    id: row.id,
    type: row.type as NoteType,
    title: row.title,
    tags: parseTags(row.tags),
    keywords: sensitive ? [] : parseTags(row.keywords),
    summary: sensitive ? null : row.summary ?? null,
    description: sensitive ? null : row.description ?? null,
  };
}

/**
 * Build a Prisma `create` input from already-decided fields. Used by POST
 * `/api/notes`. `content` must already be encrypted (with `contentIv` set)
 * when `isSensitive` is true.
 */
export interface CreateInput {
  title: string;
  content: string; // already encrypted-or-plaintext per isSensitive
  contentIv: string | null;
  description: string | null;
  type: string;
  summary: string | null;
  tags: string[];
  keywords: string[];
  isSensitive: boolean;
  reason: string | null;
}

export function buildCreateInput(input: CreateInput) {
  return {
    title: input.title,
    content: input.content,
    contentIv: input.contentIv,
    description: input.description,
    type: input.type,
    summary: input.summary,
    tags: JSON.stringify(input.tags),
    keywords: JSON.stringify(input.keywords),
    isSensitive: input.isSensitive,
    reason: input.reason,
  };
}

// --- unique-tag aggregation (for the tag-filter UI + AI dedup) -------------
//
// Tags are stored as a JSON string array per note. To list all unique tags
// (with usage counts) we scan the Note table, parse each row's tags, and
// aggregate. For a personal vault this is cheap (hundreds of notes), and we
// cache the result for 60s so repeated calls during classification + UI
// rendering don't re-scan.

export interface TagCount {
  tag: string;
  count: number;
}

let _tagsCache: { tags: TagCount[]; expiresAt: number } | null = null;
const TAGS_CACHE_TTL_MS = 60_000;

/**
 * Return all unique tags across the vault with usage counts, sorted by count
 * desc then alphabetically. Result is cached for 60s; call
 * `invalidateTagsCache()` after any create/update/delete to force a refresh.
 */
export async function getAllUniqueTags(): Promise<TagCount[]> {
  if (_tagsCache && Date.now() < _tagsCache.expiresAt) return _tagsCache.tags;
  const rows = await db.note.findMany({ select: { tags: true } });
  const counts = new Map<string, number>();
  for (const r of rows) {
    for (const t of parseTags(r.tags)) {
      counts.set(t, (counts.get(t) ?? 0) + 1);
    }
  }
  // Sort by count desc, then alphabetically — most-used first is best for both
  // the filter UI and the AI dedup prompt (top 50 sent to the LLM).
  const tags = Array.from(counts.entries())
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag, "uk"));
  _tagsCache = { tags, expiresAt: Date.now() + TAGS_CACHE_TTL_MS };
  return tags;
}

/** Just the tag strings (for the AI classifier prompt). Capped to limit tokens. */
export async function getExistingTagNames(limit = 60): Promise<string[]> {
  const tags = await getAllUniqueTags();
  return tags.slice(0, limit).map((t) => t.tag);
}

/** Invalidate the tag cache — call after creating/editing/deleting notes. */
export function invalidateTagsCache(): void {
  _tagsCache = null;
}

// --- collection helpers ----------------------------------------------------

/** Extract collection IDs from a note row's relations (if the relations were loaded). */
function parseCollectionIds(row: DbNote): string[] {
  const nc = (row as DbNote & { collections?: { collectionId: string }[] }).collections;
  if (!Array.isArray(nc)) return [];
  return nc.map((x) => x.collectionId);
}

let _collectionsCache: { cols: Collection[]; expiresAt: number } | null = null;
const COLLECTIONS_CACHE_TTL_MS = 30_000;

/**
 * List all collections with note counts, sorted by position.
 * Cached for 30s — call `invalidateCollectionsCache()` after changes.
 */
export async function getAllCollections(): Promise<Collection[]> {
  if (_collectionsCache && Date.now() < _collectionsCache.expiresAt) {
    return _collectionsCache.cols;
  }
  const rows = await db.collection.findMany({
    orderBy: { position: "asc" },
    include: { _count: { select: { notes: true } } },
  });
  const cols: Collection[] = rows.map((r) => ({
    id: r.id,
    name: r.name,
    position: r.position,
    noteCount: r._count.notes,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  }));
  _collectionsCache = { cols, expiresAt: Date.now() + COLLECTIONS_CACHE_TTL_MS };
  return cols;
}

/** Invalidate the collections cache — call after collection/note changes. */
export function invalidateCollectionsCache(): void {
  _collectionsCache = null;
}
