import { NextRequest } from "next/server";
import { uuidSchema } from "@margin/validation";
import { authenticateRequest } from "@/lib/api/auth";
import { mapNoteRow, type DbNoteRow } from "@/lib/api/mappers";
import { apiError, apiSuccess, handleCorsPreflight } from "@/lib/api/response";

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
  const { id } = await context.params;

  if (!uuidSchema.safeParse(id).success) {
    return apiError("INVALID_ID", "Invalid note ID.", 400, undefined, req);
  }

  const { data: existing } = await supabase
    .from("notes")
    .select("revision")
    .eq("id", id)
    .eq("user_id", user.id)
    .maybeSingle();

  if (!existing) {
    return apiError("NOTE_NOT_FOUND", "The requested note was not found.", 404, undefined, req);
  }

  const { data: restored, error } = await supabase
    .from("notes")
    .update({
      deleted_at: null,
      revision: Number(existing.revision) + 1,
    })
    .eq("id", id)
    .eq("user_id", user.id)
    .select("*")
    .single();

  if (error || !restored) {
    return apiError("DB_ERROR", "Failed to restore note.", 500, undefined, req);
  }

  return apiSuccess({ note: mapNoteRow(restored as DbNoteRow) }, 200, undefined, req);
}
