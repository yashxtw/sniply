import { NextRequest } from "next/server";
import { createShareSchema, uuidSchema } from "@margin/validation";
import { authenticateRequest } from "@/lib/api/auth";
import { generateSecureToken, sha256Hex } from "@/lib/api/crypto";
import { mapShareRow, type DbShareRow } from "@/lib/api/mappers";
import { checkRateLimit, getClientRateLimitKey } from "@/lib/api/rate-limit";
import {
  apiError,
  apiSuccess,
  handleCorsPreflight,
  parseJsonBody,
} from "@/lib/api/response";

export function OPTIONS(req: NextRequest) {
  return handleCorsPreflight(req);
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await authenticateRequest(req);
  if (auth.error) return auth.error;
  const { user, supabase } = auth.ctx;
  const { id: noteId } = await context.params;

  if (!uuidSchema.safeParse(noteId).success) {
    return apiError("INVALID_ID", "Invalid note ID.", 400, undefined, req);
  }

  const rl = checkRateLimit(
    getClientRateLimitKey(req, "share-create", user.id),
    30,
    60_000,
  );
  if (!rl.allowed) {
    return apiError(
      "RATE_LIMITED",
      "Too many share link requests. Try again shortly.",
      429,
      { retryAfterSec: rl.retryAfterSec },
      req,
    );
  }

  const body = await parseJsonBody(req);
  if (body.error) return body.error;

  const parsed = createShareSchema.safeParse(body.data);
  if (!parsed.success) {
    return apiError(
      "VALIDATION_ERROR",
      "Invalid share options.",
      400,
      parsed.error.flatten(),
      req,
    );
  }

  const { data: noteRow } = await supabase
    .from("notes")
    .select("id, deleted_at")
    .eq("id", noteId)
    .eq("user_id", user.id)
    .maybeSingle();

  if (!noteRow || noteRow.deleted_at) {
    return apiError("NOTE_NOT_FOUND", "The target note was not found.", 404, undefined, req);
  }

  if (parsed.data.regenerate) {
    await supabase
      .from("shares")
      .update({ revoked_at: new Date().toISOString() })
      .eq("note_id", noteId)
      .is("revoked_at", null);
  }

  const rawToken = generateSecureToken(32);
  const tokenHash = sha256Hex(rawToken);
  const expiresAt = parsed.data.expiresInDays
    ? new Date(Date.now() + parsed.data.expiresInDays * 86_400_000).toISOString()
    : null;

  const { data: created, error } = await supabase
    .from("shares")
    .insert({
      note_id: noteId,
      token_hash: tokenHash,
      expires_at: expiresAt,
    })
    .select("*")
    .single();

  if (error || !created) {
    return apiError("DB_ERROR", "Failed to create sharing link.", 500, undefined, req);
  }

  const appUrl = (
    process.env.NEXT_PUBLIC_APP_URL ||
    req.nextUrl.origin ||
    "http://localhost:3000"
  ).replace(/\/+$/, "");

  return apiSuccess(
    {
      share: mapShareRow(created as DbShareRow),
      token: rawToken,
      shareUrl: `${appUrl}/share/${rawToken}`,
    },
    201,
    undefined,
    req,
  );
}
