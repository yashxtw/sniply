import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  blockFormattingSchema,
  createBlockSchema,
  createNoteSchema,
  safeHttpUrlSchema,
  shareTokenSchema,
  syncPushSchema,
} from "@margin/validation";
import {
  generateSecureToken,
  sha256Hex,
  verifyPkceS256,
} from "../../apps/web/lib/api/crypto";

describe("Validation schemas & security checks", () => {
  it("validates notes and rejects empty titles", () => {
    expect(createNoteSchema.safeParse({ title: "System Design" }).success).toBe(true);
    expect(createNoteSchema.safeParse({ title: "   " }).success).toBe(false);
  });

  it("rejects dangerous URL protocols in sourceUrl", () => {
    expect(safeHttpUrlSchema.safeParse("https://example.com/post").success).toBe(true);
    expect(safeHttpUrlSchema.safeParse("javascript:alert(1)").success).toBe(false);
    expect(safeHttpUrlSchema.safeParse("data:text/plain,hello").success).toBe(false);

    const badBlock = createBlockSchema.safeParse({
      type: "highlight",
      content: "Valid text",
      sourceUrl: "javascript:void(0)",
    });
    expect(badBlock.success).toBe(false);
  });

  it("rejects whitespace-only block content", () => {
    const res = createBlockSchema.safeParse({
      type: "thought",
      content: "   \n\t ",
    });
    expect(res.success).toBe(false);
  });

  it("validates sync push batch payloads and enforces batch limits", () => {
    const valid = syncPushSchema.safeParse({
      operations: [
        {
          operationId: "11111111-1111-4111-8111-111111111111",
          operationType: "UPSERT_NOTE",
          payload: {
            note: {
              id: "22222222-2222-4222-8222-222222222222",
              title: "My Note",
            },
          },
        },
      ],
    });
    expect(valid.success).toBe(true);
    expect(syncPushSchema.safeParse({ operations: [] }).success).toBe(false);
  });

  it("validates sharing token format", () => {
    const token = generateSecureToken(32);
    expect(shareTokenSchema.safeParse(token).success).toBe(true);
    expect(shareTokenSchema.safeParse("short").success).toBe(false);
    expect(shareTokenSchema.safeParse("bad token with spaces!").success).toBe(false);
  });

  it("hashes tokens deterministically and verifies PKCE S256 challenges", () => {
    const token = generateSecureToken(32);
    expect(sha256Hex(token)).toHaveLength(64);

    const verifier = generateSecureToken(32);
    const challenge = createHash("sha256")
      .update(verifier, "utf8")
      .digest("base64url");

    expect(verifyPkceS256(verifier, challenge)).toBe(true);
    expect(verifyPkceS256(`${verifier}tampered`, challenge)).toBe(false);
  });

  it("validates headingLevel 1 through 6 in blockFormattingSchema", () => {
    for (const lvl of [1, 2, 3, 4, 5, 6] as const) {
      expect(blockFormattingSchema.safeParse({ headingLevel: lvl }).success).toBe(
        true,
      );
    }
    expect(blockFormattingSchema.safeParse({ headingLevel: 0 }).success).toBe(false);
    expect(blockFormattingSchema.safeParse({ headingLevel: 7 }).success).toBe(false);
  });
});
