import { NextRequest } from "next/server";
import { createBlockSchema, uuidSchema } from "@margin/validation";
import { extractDomain } from "@margin/utils";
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

  const parsed = createBlockSchema.safeParse(body.data);
  if (!parsed.success) {
    return apiError(
      "VALIDATION_ERROR",
      "Invalid block payload.",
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

  let position = parsed.data.position;
  if (position === undefined) {
    const { data: lastBlock } = await supabase
      .from("note_blocks")
      .select("position")
      .eq("note_id", noteId)
      .is("deleted_at", null)
      .order("position", { ascending: false })
      .limit(1)
      .maybeSingle();
    position = lastBlock ? Number(lastBlock.position) + 1 : 0;
  }

  const insertPayload: Record<string, unknown> = {
    note_id: noteId,
    type: parsed.data.type,
    content: parsed.data.content,
    formatting: parsed.data.formatting ?? null,
    original_text:
      parsed.data.originalText ??
      (parsed.data.type === "highlight" ? parsed.data.content : null),
    source_url: parsed.data.sourceUrl ?? null,
    source_title: parsed.data.sourceTitle ?? null,
    source_domain:
      parsed.data.sourceDomain ?? extractDomain(parsed.data.sourceUrl ?? null),
    anchor_metadata: parsed.data.anchorMetadata ?? null,
    position,
  };
  if (parsed.data.id) insertPayload.id = parsed.data.id;

  const { data: created, error } = await supabase
    .from("note_blocks")
    .insert(insertPayload)
    .select("*")
    .single();

  if (error || !created) {
    return apiError("DB_ERROR", "Failed to create block.", 500, undefined, req);
  }

  return apiSuccess(
    { block: mapNoteBlockRow(created as DbNoteBlockRow) },
    201,
    undefined,
    req,
  );
}
