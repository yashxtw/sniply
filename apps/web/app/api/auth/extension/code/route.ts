import { NextRequest } from "next/server";
import { z } from "zod";
import { authenticateRequest } from "@/lib/api/auth";
import { generateSecureToken, sha256Hex } from "@/lib/api/crypto";
import { checkRateLimit, getClientRateLimitKey } from "@/lib/api/rate-limit";
import { apiError, apiSuccess, parseJsonBody } from "@/lib/api/response";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/server";

const codeRequestSchema = z.object({
  codeChallenge: z.string().min(43).max(128),
  redirectUri: z.string().url().refine((u) => {
    try {
      const parsed = new URL(u);
      return (
        parsed.protocol === "https:" && parsed.hostname.endsWith(".chromiumapp.org")
      );
    } catch {
      return false;
    }
  }, "Redirect URI must be a valid Chromium extension redirect URL."),
});

export async function POST(req: NextRequest) {
  const auth = await authenticateRequest(req);
  if (auth.error) return auth.error;
  const { user, supabase } = auth.ctx;

  const rl = checkRateLimit(
    getClientRateLimitKey(req, "ext-code", user.id),
    20,
    60_000,
  );
  if (!rl.allowed) {
    return apiError("RATE_LIMITED", "Too many authorization attempts.", 429);
  }

  const body = await parseJsonBody(req);
  if (body.error) return body.error;

  const parsed = codeRequestSchema.safeParse(body.data);
  if (!parsed.success) {
    return apiError("VALIDATION_ERROR", "Invalid PKCE authorization request.", 400);
  }

  const { data: sessionData, error: sessionErr } = await supabase.auth.getSession();
  if (sessionErr || !sessionData.session) {
    return apiError("UNAUTHORIZED", "Active web session required.", 401);
  }

  const rawCode = generateSecureToken(32);
  const codeHash = sha256Hex(rawCode);
  const expiresAt = new Date(Date.now() + 2 * 60_000).toISOString();

  const serviceClient = createServiceRoleSupabaseClient();
  const { error: insertErr } = await serviceClient
    .from("extension_auth_codes")
    .insert({
      code_hash: codeHash,
      user_id: user.id,
      code_challenge: parsed.data.codeChallenge,
      redirect_uri: parsed.data.redirectUri,
      session_payload: {
        accessToken: sessionData.session.access_token,
        refreshToken: sessionData.session.refresh_token,
        expiresAt: sessionData.session.expires_at,
        userId: user.id,
        email: user.email ?? null,
        displayName:
          (user.user_metadata?.display_name as string | undefined) ?? null,
      },
      expires_at: expiresAt,
    });

  if (insertErr) {
    return apiError("DB_ERROR", "Failed to issue authorization code.", 500);
  }

  return apiSuccess({ code: rawCode }, 201);
}
