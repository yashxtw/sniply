import { NextRequest } from "next/server";
import { z } from "zod";
import { sha256Hex, verifyPkceS256 } from "@/lib/api/crypto";
import { checkRateLimit, getClientRateLimitKey } from "@/lib/api/rate-limit";
import {
  apiError,
  apiSuccess,
  handleCorsPreflight,
  parseJsonBody,
} from "@/lib/api/response";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/server";

const tokenRequestSchema = z.object({
  code: z.string().min(20).max(256),
  codeVerifier: z.string().min(43).max(128),
  redirectUri: z.string().url(),
});

export function OPTIONS(req: NextRequest) {
  return handleCorsPreflight(req);
}

export async function POST(req: NextRequest) {
  const rl = checkRateLimit(getClientRateLimitKey(req, "ext-token"), 30, 60_000);
  if (!rl.allowed) {
    return apiError("RATE_LIMITED", "Too many token exchange requests.", 429, undefined, req);
  }

  const body = await parseJsonBody(req);
  if (body.error) return body.error;

  const parsed = tokenRequestSchema.safeParse(body.data);
  if (!parsed.success) {
    return apiError("VALIDATION_ERROR", "Invalid token exchange payload.", 400, undefined, req);
  }

  const codeHash = sha256Hex(parsed.data.code);
  const serviceClient = createServiceRoleSupabaseClient();

  const { data: row, error } = await serviceClient
    .from("extension_auth_codes")
    .select("*")
    .eq("code_hash", codeHash)
    .maybeSingle();

  if (error || !row) {
    return apiError("INVALID_CODE", "Invalid or unknown authorization code.", 400, undefined, req);
  }

  if (row.consumed_at !== null) {
    return apiError("CODE_ALREADY_USED", "Authorization code has already been used.", 400, undefined, req);
  }

  if (new Date(row.expires_at).getTime() <= Date.now()) {
    return apiError("CODE_EXPIRED", "Authorization code has expired.", 400, undefined, req);
  }

  if (row.redirect_uri !== parsed.data.redirectUri) {
    return apiError("REDIRECT_URI_MISMATCH", "Redirect URI mismatch.", 400, undefined, req);
  }

  if (!verifyPkceS256(parsed.data.codeVerifier, row.code_challenge)) {
    return apiError("PKCE_VERIFICATION_FAILED", "PKCE verifier mismatch.", 400, undefined, req);
  }

  // Mark code single-use consumed
  await serviceClient
    .from("extension_auth_codes")
    .update({ consumed_at: new Date().toISOString() })
    .eq("code_hash", codeHash);

  return apiSuccess(row.session_payload, 200, undefined, req);
}
