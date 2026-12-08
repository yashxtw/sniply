import { NextRequest } from "next/server";
import { uuidSchema } from "@margin/validation";
import { authenticateRequest } from "@/lib/api/auth";
import { extractJoinedUserId } from "@/lib/api/mappers";
import { apiError, apiSuccess, handleCorsPreflight } from "@/lib/api/response";

export function OPTIONS(req: NextRequest) {
  return handleCorsPreflight(req);
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await authenticateRequest(req);
  if (auth.error) return auth.error;
  const { user, supabase } = auth.ctx;
  const { id: shareId } = await context.params;

  if (!uuidSchema.safeParse(shareId).success) {
    return apiError("INVALID_ID", "Invalid share ID.", 400, undefined, req);
  }

  const { data: existing } = await supabase
    .from("shares")
    .select("id, notes!inner(user_id)")
    .eq("id", shareId)
    .maybeSingle();

  if (!existing || extractJoinedUserId(existing.notes) !== user.id) {
    return apiError("SHARE_NOT_FOUND", "Sharing link not found.", 404, undefined, req);
  }

  const { error } = await supabase
    .from("shares")
    .update({ revoked_at: new Date().toISOString() })
    .eq("id", shareId);

  if (error) {
    return apiError("DB_ERROR", "Failed to revoke sharing link.", 500, undefined, req);
  }

  return apiSuccess({ revokedId: shareId }, 200, undefined, req);
}
