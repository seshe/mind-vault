import { describe, expect, test } from "bun:test";

import { detectSensitive, inferTypeLocally } from "../src/lib/classifier";

describe("detectSensitive", () => {
  test.each([
    "password: S0meP@ss",
    "Tr0ub4dor&3",
    "CorrectHorseBatteryStaple!",
    "github_pat_11AA22BB33CC44DD55EE66FF77GG88HH",
    "0123456789abcdef0123456789abcdef",
  ])("marks likely secrets as sensitive: %s", (value) => {
    expect(detectSensitive(value).isSensitive).toBe(true);
  });

  test.each([
    "docker compose up --build",
    "https://example.com/docs",
    "Remember to update the deployment runbook tomorrow",
  ])("does not flag ordinary content: %s", (value) => {
    expect(detectSensitive(value).isSensitive).toBe(false);
  });
});

describe("inferTypeLocally", () => {
  test("recognizes common fallback types", () => {
    expect(inferTypeLocally("https://example.com")).toBe("link");
    expect(inferTypeLocally("docker compose up --build")).toBe("command");
    expect(inferTypeLocally("API_URL=http://localhost:3000")).toBe("config");
  });
});
