// Mind Vault — decides how an edited note is stored.
//
// Pure logic without DB access: takes the current plaintext and the requested
// changes, returns the sensitivity, type and plaintext to store.

import { detectSensitive } from "@/lib/classifier";
import { isSensitiveType } from "@/lib/types";

export interface NoteState {
  type: string;
  isSensitive: boolean;
  content: string; // plaintext
  description: string | null; // plaintext
}

export interface NoteChanges {
  type?: string;
  content?: string;
  description?: string | null;
}

export interface ResolvedNote extends NoteState {
  /** The note was public before this edit and is sensitive now. */
  promoted: boolean;
  /** Set when the detector, not the user, made the note sensitive. */
  detectedReason: string | null;
}

/**
 * A public note becomes sensitive when the user picks a sensitive type or when
 * the text changed in this edit contains a secret. Unchanged text is not
 * re-checked: a user who marked a false positive as public must be able to edit
 * the title or tags without the note turning sensitive again.
 */
export function resolveNoteUpdate(current: NoteState, changes: NoteChanges): ResolvedNote {
  const content = changes.content ?? current.content;
  const description =
    changes.description !== undefined ? changes.description : current.description;
  let type = changes.type ?? current.type;
  let isSensitive =
    changes.type !== undefined ? isSensitiveType(type) : current.isSensitive;
  let detectedReason: string | null = null;

  if (!current.isSensitive && !isSensitive) {
    const detection = detectSensitive(
      content !== current.content ? content : "",
      description !== current.description ? description : null
    );
    if (detection.isSensitive) {
      isSensitive = true;
      type = detection.type;
      detectedReason = detection.reason;
    }
  }

  return {
    type,
    isSensitive,
    content,
    description,
    promoted: isSensitive && !current.isSensitive,
    detectedReason,
  };
}
