import { beforeAll, describe, expect, test } from "bun:test";

beforeAll(() => {
  process.env.MINDVAULT_KEY = "11".repeat(32);
});

describe("AES-256-GCM helpers", () => {
  test("encrypts and decrypts a value", async () => {
    const { decrypt, encrypt } = await import("../src/lib/crypto");
    const encrypted = encrypt("test secret");

    expect(encrypted.content).not.toContain("test secret");
    expect(decrypt(encrypted.content, encrypted.iv)).toBe("test secret");
  });

  test("rejects tampered ciphertext", async () => {
    const { decrypt, encrypt } = await import("../src/lib/crypto");
    const encrypted = encrypt("test secret");
    const tampered = `${encrypted.content.slice(0, -2)}AA`;

    expect(() => decrypt(tampered, encrypted.iv)).toThrow();
  });
});
