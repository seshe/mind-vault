// Mind Vault — backup file format and import planning.
//
// Pure logic without DB access. Export format:
//   version 1: { notes }
//   version 2: { collections, notes[].collectionIds } added
// Import accepts both.

import { isNoteType, isSensitiveType } from "@/lib/types";

export const BACKUP_VERSION = 2;

export interface BackupNoteRow {
  id: string | null; // null = let the DB generate one
  title: string;
  content: string; // ciphertext for sensitive notes
  contentIv: string | null;
  description: string | null;
  type: string;
  summary: string | null;
  tags: string; // JSON string array
  keywords: string; // JSON string array
  isSensitive: boolean;
  reason: string | null;
  createdAt: Date | null; // null = missing or invalid in the file
  updatedAt: Date | null;
  collectionIds: string[]; // ids as written in the file
}

export interface BackupCollectionRow {
  id: string;
  name: string;
}

export interface ParsedBackup {
  notes: BackupNoteRow[];
  collections: BackupCollectionRow[];
  invalid: number;
}

const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

function asId(v: unknown): string | null {
  return typeof v === "string" && ID_RE.test(v) ? v : null;
}

function asText(v: unknown): string | null {
  return typeof v === "string" ? v : null;
}

function asDate(v: unknown): Date | null {
  if (typeof v !== "string") return null;
  const d = new Date(v);
  return isNaN(d.getTime()) ? null : d;
}

/** Accepts an array or its JSON string; anything else becomes "[]". */
function asStringArrayJson(v: unknown): string {
  let value = v;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      return "[]";
    }
  }
  if (!Array.isArray(value)) return "[]";
  return JSON.stringify(value.filter((x) => typeof x === "string"));
}

function parseNote(item: unknown): BackupNoteRow | null {
  if (!item || typeof item !== "object") return null;
  const n = item as Record<string, unknown>;

  const title = asText(n.title);
  const content = asText(n.content);
  if (!title || !content) return null;

  const rawType = asText(n.type) ?? "note";
  let type: string = isNoteType(rawType) ? rawType : "note";
  const isSensitive = n.isSensitive === true || isSensitiveType(type);
  if (isSensitive && !isSensitiveType(type)) type = "secret";

  // Sensitive rows must carry the IV produced by AES-GCM encryption.
  const contentIv = isSensitive ? asText(n.contentIv)?.trim() || null : null;
  if (isSensitive && !contentIv) return null;

  return {
    id: asId(n.id),
    title: title.slice(0, 300),
    content,
    contentIv,
    description: asText(n.description),
    type,
    summary: asText(n.summary),
    tags: asStringArrayJson(n.tags),
    keywords: asStringArrayJson(n.keywords),
    isSensitive,
    reason: asText(n.reason),
    createdAt: asDate(n.createdAt),
    updatedAt: asDate(n.updatedAt),
    collectionIds: Array.isArray(n.collectionIds)
      ? n.collectionIds.map(asId).filter((x): x is string => x !== null)
      : [],
  };
}

/** Validate a backup file. Returns null when it has no `notes` array. */
export function parseBackup(payload: unknown): ParsedBackup | null {
  if (!payload || typeof payload !== "object") return null;
  const p = payload as Record<string, unknown>;
  if (!Array.isArray(p.notes)) return null;

  const notes: BackupNoteRow[] = [];
  let invalid = 0;
  for (const item of p.notes) {
    const note = parseNote(item);
    if (note) notes.push(note);
    else invalid++;
  }

  const collections: BackupCollectionRow[] = [];
  for (const item of Array.isArray(p.collections) ? p.collections : []) {
    const c = (item ?? {}) as Record<string, unknown>;
    const id = asId(c.id);
    const name = asText(c.name)?.trim().slice(0, 60);
    if (id && name) collections.push({ id, name });
  }

  return { notes, collections, invalid };
}

export interface ExistingVault {
  notes: { id: string; title: string; createdAt: Date }[];
  collections: { id: string; name: string }[];
}

export interface ImportPlan {
  newCollections: BackupCollectionRow[];
  /** `collectionIds` are already mapped to ids in this vault. */
  newNotes: BackupNoteRow[];
  duplicates: number;
  wrongKey: number;
}

/** Older versions imported notes under new ids, so ids alone are not enough. */
function fingerprint(title: string, createdAt: Date): string {
  return `${createdAt.getTime()}|${title}`;
}

/**
 * Decide what an import adds. Existing notes are never changed: a note counts
 * as a duplicate when its id, or its title and creation time, are already in
 * the vault. Collections are matched by id, then by name.
 * @param canDecrypt false when a sensitive note was encrypted with another key.
 */
export function planImport(
  backup: ParsedBackup,
  existing: ExistingVault,
  canDecrypt: (note: BackupNoteRow) => boolean
): ImportPlan {
  const plan: ImportPlan = { newCollections: [], newNotes: [], duplicates: 0, wrongKey: 0 };

  const nameKey = (name: string) => name.trim().toLowerCase();
  const collectionIds = new Set(existing.collections.map((c) => c.id));
  const idByName = new Map(existing.collections.map((c) => [nameKey(c.name), c.id]));
  const collectionMap = new Map<string, string>(); // file id → vault id
  for (const c of backup.collections) {
    if (collectionMap.has(c.id)) continue;
    const match = collectionIds.has(c.id) ? c.id : idByName.get(nameKey(c.name));
    if (match) {
      collectionMap.set(c.id, match);
      continue;
    }
    plan.newCollections.push(c);
    collectionMap.set(c.id, c.id);
    collectionIds.add(c.id);
    idByName.set(nameKey(c.name), c.id);
  }

  const noteIds = new Set(existing.notes.map((n) => n.id));
  const fingerprints = new Set(existing.notes.map((n) => fingerprint(n.title, n.createdAt)));
  for (const note of backup.notes) {
    const print = note.createdAt ? fingerprint(note.title, note.createdAt) : null;
    if ((note.id && noteIds.has(note.id)) || (print && fingerprints.has(print))) {
      plan.duplicates++;
      continue;
    }
    if (note.isSensitive && !canDecrypt(note)) {
      plan.wrongKey++;
      continue;
    }
    if (note.id) noteIds.add(note.id);
    if (print) fingerprints.add(print);
    const mapped = note.collectionIds
      .map((id) => collectionMap.get(id))
      .filter((id): id is string => id !== undefined);
    plan.newNotes.push({ ...note, collectionIds: [...new Set(mapped)] });
  }

  return plan;
}
