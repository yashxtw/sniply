import { NextRequest } from "next/server";
import { uuidSchema } from "@margin/validation";
import { authenticateRequest } from "@/lib/api/auth";
import { mapShareRow, type DbShareRow } from "@/lib/api/mappers";
import { apiError, apiSuccess, handleCorsPreflight } from "@/lib/api/response";

export function OPTIONS(req: NextRequest) {
  return handleCorsPreflight(req);
}

export async function GET(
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

  const { data: noteRow } = await supabase
    .from("notes")
    .select("id")
    .eq("id", noteId)
    .eq("user_id", user.id)
    .maybeSingle();

  if (!noteRow) {
    return apiError("NOTE_NOT_FOUND", "Note not found.", 404, undefined, req);
  }

  const { data: shares, error } = await supabase
    .from("shares")
    .select("*")
    .eq("note_id", noteId)
    .order("created_at", { ascending: false });

  if (error) {
    return apiError("DB_ERROR", "Failed to load shares.", 500, undefined, req);
  }

  return apiSuccess(
    { shares: ((shares ?? []) as DbShareRow[]).map(mapShareRow) },
    200,
    undefined,
    req,
  );
}
