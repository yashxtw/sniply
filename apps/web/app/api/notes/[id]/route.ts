import { NextRequest } from "next/server";
import { updateNoteSchema, uuidSchema } from "@margin/validation";
import { authenticateRequest } from "@/lib/api/auth";
import {
  mapNoteRow,
  type DbNoteBlockRow,
  type DbNoteRow,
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

export async function GET(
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

  const { data: noteRow, error } = await supabase
    .from("notes")
    .select("*")
    .eq("id", id)
    .eq("user_id", user.id)
    .maybeSingle();

  if (error || !noteRow) {
    return apiError("NOTE_NOT_FOUND", "The requested note was not found.", 404, undefined, req);
  }

  const [blocksRes, sharesRes, colRes] = await Promise.all([
    supabase
      .from("note_blocks")
      .select("*")
      .eq("note_id", id)
      .is("deleted_at", null)
      .order("position", { ascending: true }),
    supabase
      .from("shares")
      .select("id, expires_at, revoked_at")
      .eq("note_id", id)
      .is("revoked_at", null),
    noteRow.collection_id
      ? supabase
          .from("collections")
          .select("name")
          .eq("id", noteRow.collection_id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  const nowMs = Date.now();
  const hasActiveShare = (sharesRes.data ?? []).some(
    (s: { expires_at: string | null; revoked_at: string | null }) =>
      !s.revoked_at && (!s.expires_at || new Date(s.expires_at).getTime() > nowMs),
  );

  return apiSuccess(
    {
      note: mapNoteRow(noteRow as DbNoteRow, {
        blocks: (blocksRes.data ?? []) as DbNoteBlockRow[],
        collectionName: colRes.data?.name ?? null,
        hasActiveShare,
      }),
    },
    200,
    undefined,
    req,
  );
}

export async function PATCH(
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

  const body = await parseJsonBody(req);
  if (body.error) return body.error;

  const parsed = updateNoteSchema.safeParse(body.data);
  if (!parsed.success) {
    return apiError(
      "VALIDATION_ERROR",
      "Invalid note update payload.",
      400,
      parsed.error.flatten(),
      req,
    );
  }

  const { data: existing, error: fetchErr } = await supabase
    .from("notes")
    .select("*")
    .eq("id", id)
    .eq("user_id", user.id)
    .maybeSingle();

  if (fetchErr || !existing) {
    return apiError("NOTE_NOT_FOUND", "The requested note was not found.", 404, undefined, req);
  }

  if (
    parsed.data.expectedRevision !== undefined &&
    Number(existing.revision) !== parsed.data.expectedRevision
  ) {
    return apiError(
      "REVISION_CONFLICT",
      "The note was modified elsewhere. Refresh before saving.",
      409,
      { serverRevision: existing.revision },
      req,
    );
  }

  if (parsed.data.collectionId) {
    const { data: col } = await supabase
      .from("collections")
      .select("id")
      .eq("id", parsed.data.collectionId)
      .eq("user_id", user.id)
      .maybeSingle();
    if (!col) {
      return apiError(
        "COLLECTION_NOT_FOUND",
        "The specified collection does not exist.",
        404,
        undefined,
        req,
      );
    }
  }

  const patch: Record<string, unknown> = {
    revision: Number(existing.revision) + 1,
  };
  if (parsed.data.title !== undefined) patch.title = parsed.data.title;
  if (parsed.data.collectionId !== undefined) patch.collection_id = parsed.data.collectionId;
  if (parsed.data.isFavorite !== undefined) patch.is_favorite = parsed.data.isFavorite;

  const { data: updated, error: updateErr } = await supabase
    .from("notes")
    .update(patch)
    .eq("id", id)
    .eq("user_id", user.id)
    .select("*")
    .single();

  if (updateErr || !updated) {
    return apiError("DB_ERROR", "Failed to update note.", 500, undefined, req);
  }

  return apiSuccess({ note: mapNoteRow(updated as DbNoteRow) }, 200, undefined, req);
}

export async function DELETE(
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

  const { data: updated, error } = await supabase
    .from("notes")
    .update({
      deleted_at: new Date().toISOString(),
      revision: Number(existing.revision) + 1,
    })
    .eq("id", id)
    .eq("user_id", user.id)
    .select("*")
    .single();

  if (error || !updated) {
    return apiError("DB_ERROR", "Failed to move note to trash.", 500, undefined, req);
  }

  return apiSuccess({ note: mapNoteRow(updated as DbNoteRow) }, 200, undefined, req);
}
