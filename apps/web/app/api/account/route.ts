import { NextRequest } from "next/server";
import { authenticateRequest } from "@/lib/api/auth";
import { checkRateLimit, getClientRateLimitKey } from "@/lib/api/rate-limit";
import { apiError, apiSuccess, handleCorsPreflight } from "@/lib/api/response";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/server";

export function OPTIONS(req: NextRequest) {
  return handleCorsPreflight(req);
}

export async function DELETE(req: NextRequest) {
  const auth = await authenticateRequest(req);
  if (auth.error) return auth.error;
  const { user } = auth.ctx;

  const rl = checkRateLimit(
    getClientRateLimitKey(req, "account-delete", user.id),
    5,
    60_000,
  );
  if (!rl.allowed) {
    return apiError("RATE_LIMITED", "Too many account deletion requests.", 429, undefined, req);
  }

  const serviceClient = createServiceRoleSupabaseClient();

  // Revoke any active shares explicitly before cascade deletion
  const { data: userNotes } = await serviceClient
    .from("notes")
    .select("id")
    .eq("user_id", user.id);

  const noteIds = (userNotes ?? []).map((n: { id: string }) => n.id);
  if (noteIds.length > 0) {
    await serviceClient
      .from("shares")
      .update({ revoked_at: new Date().toISOString() })
      .in("note_id", noteIds)
      .is("revoked_at", null);
  }

  const { error: deleteErr } = await serviceClient.auth.admin.deleteUser(user.id);
  if (deleteErr) {
    return apiError(
      "ACCOUNT_DELETE_FAILED",
      deleteErr.message || "Failed to delete account.",
      500,
      undefined,
      req,
    );
  }

  return apiSuccess({ deleted: true }, 200, undefined, req);
}
