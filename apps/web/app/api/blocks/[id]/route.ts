import { NextRequest } from "next/server";
import { updateBlockSchema, uuidSchema } from "@margin/validation";
import { authenticateRequest } from "@/lib/api/auth";
import {
  extractJoinedUserId,
  mapNoteBlockRow,
  type DbNoteBlockRow,
} from "@/lib/api/mappers";
import {
  apiError,
  apiSuccess,
  handleCorsPreflight,
  parseJsonBody,
} from "@/lib/api/response";

export function OPTIONS(req: NextRequest) {
  return handleCorsPreflight(req);
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await authenticateRequest(req);
  if (auth.error) return auth.error;
  const { user, supabase } = auth.ctx;
  const { id: blockId } = await context.params;

  if (!uuidSchema.safeParse(blockId).success) {
    return apiError("INVALID_ID", "Invalid block ID.", 400, undefined, req);
  }

  const body = await parseJsonBody(req);
  if (body.error) return body.error;

  const parsed = updateBlockSchema.safeParse(body.data);
  if (!parsed.success) {
    return apiError(
      "VALIDATION_ERROR",
      "Invalid block update payload.",
      400,
      parsed.error.flatten(),
      req,
    );
  }

  const { data: existingBlock } = await supabase
    .from("note_blocks")
    .select("*, notes!inner(user_id)")
    .eq("id", blockId)
    .is("deleted_at", null)
    .maybeSingle();

  if (!existingBlock || extractJoinedUserId(existingBlock.notes) !== user.id) {
    return apiError("BLOCK_NOT_FOUND", "The requested block was not found.", 404, undefined, req);
  }

  if (
    parsed.data.expectedRevision !== undefined &&
    Number(existingBlock.revision) !== parsed.data.expectedRevision
  ) {
    return apiError(
      "REVISION_CONFLICT",
      "The block was modified elsewhere.",
      409,
      { serverRevision: existingBlock.revision },
      req,
    );
  }

  const patch: Record<string, unknown> = {
    revision: Number(existingBlock.revision) + 1,
  };
  if (parsed.data.type !== undefined) patch.type = parsed.data.type;
  if (parsed.data.content !== undefined) patch.content = parsed.data.content;
  if (parsed.data.formatting !== undefined) patch.formatting = parsed.data.formatting;
  if (parsed.data.position !== undefined) patch.position = parsed.data.position;

  const { data: updated, error } = await supabase
    .from("note_blocks")
    .update(patch)
    .eq("id", blockId)
    .select("*")
    .single();

  if (error || !updated) {
    return apiError("DB_ERROR", "Failed to update block.", 500, undefined, req);
  }

  return apiSuccess(
    { block: mapNoteBlockRow(updated as DbNoteBlockRow) },
    200,
    undefined,
    req,
  );
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await authenticateRequest(req);
  if (auth.error) return auth.error;
  const { user, supabase } = auth.ctx;
  const { id: blockId } = await context.params;

  if (!uuidSchema.safeParse(blockId).success) {
    return apiError("INVALID_ID", "Invalid block ID.", 400, undefined, req);
  }

  const { data: existingBlock } = await supabase
    .from("note_blocks")
    .select("id, revision, notes!inner(user_id)")
    .eq("id", blockId)
    .is("deleted_at", null)
    .maybeSingle();

  if (!existingBlock || extractJoinedUserId(existingBlock.notes) !== user.id) {
    return apiError("BLOCK_NOT_FOUND", "The requested block was not found.", 404, undefined, req);
  }

  const { error } = await supabase
    .from("note_blocks")
    .update({
      deleted_at: new Date().toISOString(),
      revision: Number(existingBlock.revision) + 1,
    })
    .eq("id", blockId);

  if (error) {
    return apiError("DB_ERROR", "Failed to delete block.", 500, undefined, req);
  }

  return apiSuccess({ deletedId: blockId }, 200, undefined, req);
}
