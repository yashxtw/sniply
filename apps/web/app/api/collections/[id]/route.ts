import { NextRequest } from "next/server";
import { updateCollectionSchema, uuidSchema } from "@margin/validation";
import { authenticateRequest } from "@/lib/api/auth";
import { mapCleanCollection, type DbCollectionRow } from "@/lib/api/mappers";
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
  const { id } = await context.params;

  if (!uuidSchema.safeParse(id).success) {
    return apiError("INVALID_ID", "Invalid collection ID.", 400, undefined, req);
  }

  const body = await parseJsonBody(req);
  if (body.error) return body.error;

  const parsed = updateCollectionSchema.safeParse(body.data);
  if (!parsed.success) {
    return apiError(
      "VALIDATION_ERROR",
      "Invalid collection update payload.",
      400,
      parsed.error.flatten(),
      req,
    );
  }

  const { data, error } = await supabase
    .from("collections")
    .update({ name: parsed.data.name })
    .eq("id", id)
    .eq("user_id", user.id)
    .select("*")
    .maybeSingle();

  if (error) {
    if (error.code === "23505") {
      return apiError(
        "DUPLICATE_COLLECTION",
        "A collection with this name already exists.",
        409,
        undefined,
        req,
      );
    }
    return apiError("DB_ERROR", "Failed to rename collection.", 500, undefined, req);
  }

  if (!data) {
    return apiError("COLLECTION_NOT_FOUND", "Collection not found.", 404, undefined, req);
  }

  return apiSuccess(
    { collection: mapCleanCollection(data as DbCollectionRow) },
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
  const { id } = await context.params;

  if (!uuidSchema.safeParse(id).success) {
    return apiError("INVALID_ID", "Invalid collection ID.", 400, undefined, req);
  }

  // Notes in this collection have ON DELETE SET NULL, moving them safely to unorganized
  const { data, error } = await supabase
    .from("collections")
    .delete()
    .eq("id", id)
    .eq("user_id", user.id)
    .select("id")
    .maybeSingle();

  if (error) {
    return apiError("DB_ERROR", "Failed to delete collection.", 500, undefined, req);
  }

  if (!data) {
    return apiError("COLLECTION_NOT_FOUND", "Collection not found.", 404, undefined, req);
  }

  return apiSuccess({ deletedId: id }, 200, undefined, req);
}
