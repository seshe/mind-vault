// Mind Vault — AES-256-GCM crypto helpers.
// Local single-user tool: sensitive content is encrypted at rest with a
// 256-bit key. The key MUST come from `process.env.MINDVAULT_KEY` as
// either 64 hexadecimal characters or a base64-encoded 32-byte value.
// There is intentionally no shared fallback key.

import crypto from "node:crypto";

const ALGO = "aes-256-gcm";
const IV_BYTES = 12; // 96-bit IV is recommended for GCM

// Masked placeholder used in list previews for sensitive notes (8 bullets).
export const maskValue = "••••••••";

function resolveKey(): Buffer {
  const raw = process.env.MINDVAULT_KEY?.trim();
  if (!raw) {
    throw new Error(
      "MINDVAULT_KEY is required. Generate one with: openssl rand -hex 32"
    );
  }

  if (/^[0-9a-fA-F]{64}$/.test(raw)) {
    return Buffer.from(raw, "hex");
  }

  const base64 = Buffer.from(raw, "base64");
  if (base64.length === 32 && base64.toString("base64").replace(/=+$/, "") === raw.replace(/=+$/, "")) {
    return base64;
  }

  throw new Error(
    "MINDVAULT_KEY must be 64 hexadecimal characters or a base64-encoded 32-byte value"
  );
}

let _key: Buffer | null = null;
function getKey(): Buffer {
  if (!_key) _key = resolveKey();
  return _key;
}

export interface EncryptedPayload {
  content: string; // base64 ciphertext + GCM auth tag
  iv: string; // base64 IV
}

/**
 * Encrypt a plaintext string with AES-256-GCM.
 * @returns base64 ciphertext (with the GCM auth tag appended) and base64 IV.
 */
export function encrypt(plain: string): EncryptedPayload {
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv(ALGO, getKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  // Pack tag at the end so decrypt() can split it off deterministically.
  const packed = Buffer.concat([encrypted, tag]);
  return {
    content: packed.toString("base64"),
    iv: iv.toString("base64"),
  };
}

/**
 * Decrypt a base64 payload produced by `encrypt`.
 * @throws on auth failure (tampering / wrong key).
 */
export function decrypt(content: string, iv: string): string {
  const packed = Buffer.from(content, "base64");
  const ivBuf = Buffer.from(iv, "base64");
  if (packed.length < 17) {
    throw new Error("Invalid ciphertext: too short");
  }
  // GCM auth tag is the trailing 16 bytes.
  const tag = packed.subarray(packed.length - 16);
  const ciphertext = packed.subarray(0, packed.length - 16);
  const decipher = crypto.createDecipheriv(ALGO, getKey(), ivBuf);
  decipher.setAuthTag(tag);
  const plain = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return plain.toString("utf8");
}

const INLINE_PREFIX = "enc:v1:";

/** Encrypt into one self-contained string, for columns without an IV column. */
export function encryptInline(plain: string): string {
  if (!plain) return "";
  const payload = encrypt(plain);
  return `${INLINE_PREFIX}${payload.iv}:${payload.content}`;
}

/** Like `encryptInline`, but leaves an already encrypted value untouched. */
export function sealInline(value: string | null): string | null {
  if (!value) return null;
  return isEncryptedInline(value) ? value : encryptInline(value);
}

/**
 * Reverse of `encryptInline`. Values without the prefix are legacy plaintext
 * and are returned as they are.
 * @throws on auth failure (tampering / wrong key).
 */
export function decryptInline(value: string): string {
  if (!isEncryptedInline(value)) return value;
  const packed = value.slice(INLINE_PREFIX.length);
  const separator = packed.indexOf(":");
  if (separator < 1) return "";
  return decrypt(packed.slice(separator + 1), packed.slice(0, separator));
}

export function isEncryptedInline(value: string): boolean {
  return value.startsWith(INLINE_PREFIX);
}
