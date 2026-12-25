// Mind Vault — shared types.
// These shapes are the PUBLIC API contract used by both the backend
// (Prisma rows ↔ JSON) and the frontend agent.

export type SensitiveType =
  | "password"
  | "api_key"
  | "token"
  | "private_key"
  | "credential"
  | "secret";

export type PublicType =
  | "instruction"
  | "command"
  | "code"
  | "link"
  | "config"
  | "note"
  | "contact"
  | "snippet";

export type NoteType = SensitiveType | PublicType;

export const SENSITIVE_TYPES: SensitiveType[] = [
  "password",
  "api_key",
  "token",
  "private_key",
  "credential",
  "secret",
];

export const PUBLIC_TYPES: PublicType[] = [
  "instruction",
  "command",
  "code",
  "link",
  "config",
  "note",
  "contact",
  "snippet",
];

export function isSensitiveType(t: string): t is SensitiveType {
  return (SENSITIVE_TYPES as string[]).includes(t);
}

export function isPublicType(t: string): t is PublicType {
  return (PUBLIC_TYPES as string[]).includes(t);
}

export function isNoteType(t: string): t is NoteType {
  return isSensitiveType(t) || isPublicType(t);
}

// Full note with decrypted plaintext content (used for detail/edit/search matches)
export interface FullNote {
  id: string;
  title: string;
  content: string; // plaintext (decrypted for sensitive)
  description: string | null;
  type: NoteType;
  summary: string | null;
  tags: string[];
  keywords: string[];
  isSensitive: boolean;
  reason: string | null;
  collectionIds: string[]; // collections this note belongs to
  createdAt: string;
  updatedAt: string;
}

// List item — never includes raw content; contentPreview is "••••••••" for sensitive, else ~160 chars
export interface ListItemNote {
  id: string;
  title: string;
  description: string | null;
  type: NoteType;
  summary: string | null;
  tags: string[];
  keywords: string[];
  isSensitive: boolean;
  reason: string | null;
  contentPreview: string;
  collectionIds: string[];
  createdAt: string;
  updatedAt: string;
}

// Item passed to the LLM semantic-search index.
// IMPORTANT: for sensitive notes, `summary` and `description` are stripped
// to `null` by the caller (notes.ts) BEFORE this object ever leaves the
// server. The LLM must NEVER see sensitive summary/description/content.
export interface SearchIndexItem {
  id: string;
  type: NoteType;
  title: string;
  tags: string[];
  keywords: string[];
  summary: string | null;
  description: string | null;
}

// Result shape returned by the LLM classifier for non-sensitive content.
export interface LLMResult {
  title: string;
  type: PublicType;
  summary: string | null;
  tags: string[];
  keywords: string[];
}

// Result of the local sensitive detector.
export interface Detection {
  isSensitive: boolean;
  type: SensitiveType; // best guess; "secret" if generic
  reason: string; // human-readable why
  score: number;
  hasSecretValue: boolean; // an actual secret was found, not just a keyword
}

// A user-created collection (folder/tab for organizing notes).
export interface Collection {
  id: string;
  name: string;
  position: number;
  noteCount: number;
  createdAt: string;
  updatedAt: string;
}
