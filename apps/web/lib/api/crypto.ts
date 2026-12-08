import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

export function generateSecureToken(byteLength = 32): string {
  return randomBytes(byteLength).toString("base64url");
}

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

export function verifyPkceS256(verifier: string, expectedChallenge: string): boolean {
  const digest = createHash("sha256")
    .update(verifier, "utf8")
    .digest("base64url");
  const a = Buffer.from(digest, "utf8");
  const b = Buffer.from(expectedChallenge, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}
