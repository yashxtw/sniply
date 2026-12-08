import { NextRequest } from "next/server";
import { reorderBlocksSchema, uuidSchema } from "@margin/validation";
import { authenticateRequest } from "@/lib/api/auth";
import { mapNoteBlockRow, type DbNoteBlockRow } from "@/lib/api/mappers";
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

  const body = await parseJsonBody(req);
  if (body.error) return body.error;

  const parsed = reorderBlocksSchema.safeParse(body.data);
  if (!parsed.success) {
    return apiError(
      "VALIDATION_ERROR",
      "Invalid reorder payload.",
      400,
      parsed.error.flatten(),
      req,
    );
  }

  const { data, error } = await supabase.rpc("reorder_note_blocks", {
    p_note_id: noteId,
    p_user_id: user.id,
    p_block_ids: parsed.data.blockIds,
  });

  if (error) {
    return apiError(
      error.code === "42501" ? "NOTE_NOT_FOUND" : "DB_ERROR",
      error.message || "Failed to reorder blocks.",
      error.code === "42501" ? 404 : 500,
      undefined,
      req,
    );
  }

  const mapped = ((data ?? []) as DbNoteBlockRow[]).map(mapNoteBlockRow);
  return apiSuccess({ blocks: mapped }, 200, undefined, req);
}
