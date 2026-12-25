// Mind Vault — filtering and sorting shared by the note list and AI search.
//
// Pure logic without DB access. Type, sensitivity and collection are filtered
// by the database; tags are stored as JSON and Cyrillic case folding is not
// supported by SQLite, so tag, text and order are handled here.

import type { Note as DbNote } from "@/generated/prisma/client";

export const SORT_KEYS = ["newest", "oldest", "type", "title"] as const;
export type SortKey = (typeof SORT_KEYS)[number];

export function parseSortKey(v: unknown): SortKey {
  return SORT_KEYS.find((k) => k === v) ?? "newest";
}

export function buildNoteWhere(filter: {
  type?: string | null;
  sensitive?: boolean | null;
  collectionId?: string | null;
}) {
  return {
    ...(filter.type ? { type: filter.type } : {}),
    ...(typeof filter.sensitive === "boolean" ? { isSensitive: filter.sensitive } : {}),
    ...(filter.collectionId
      ? { collections: { some: { collectionId: filter.collectionId } } }
      : {}),
  };
}

export function hasTag(tags: string[], tag: string): boolean {
  const wanted = tag.trim().toLowerCase();
  return tags.some((t) => t.toLowerCase() === wanted);
}

/**
 * Case-insensitive substring match. The content is searched only in public
 * notes: secrets are neither decrypted for a search nor revealed by its result.
 */
export function matchesText(
  row: Pick<DbNote, "title" | "summary" | "type" | "content" | "isSensitive">,
  meta: { description: string | null; tags: string[]; keywords: string[] },
  query: string
): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return [
    row.title,
    meta.description,
    row.summary,
    row.type,
    ...meta.tags,
    ...meta.keywords,
    row.isSensitive ? null : row.content,
  ].some((text) => text?.toLowerCase().includes(q));
}

/** Returns a new array. Ties fall back to newest first, so pages stay stable. */
export function sortNotes<T extends Pick<DbNote, "id" | "title" | "type" | "createdAt">>(
  rows: T[],
  sort: SortKey
): T[] {
  const newest = (a: T, b: T) =>
    b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id);
  const byTitle = (a: T, b: T) => a.title.localeCompare(b.title, "uk");
  const compare: Record<SortKey, (a: T, b: T) => number> = {
    newest,
    oldest: (a, b) => -newest(a, b),
    type: (a, b) => a.type.localeCompare(b.type) || byTitle(a, b) || newest(a, b),
    title: (a, b) => byTitle(a, b) || newest(a, b),
  };
  return [...rows].sort(compare[sort]);
}
