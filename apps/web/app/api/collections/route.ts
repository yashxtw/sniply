import { NextRequest } from "next/server";
import { createCollectionSchema } from "@margin/validation";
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

export async function GET(req: NextRequest) {
  const auth = await authenticateRequest(req);
  if (auth.error) return auth.error;
  const { user, supabase } = auth.ctx;

  const [colsRes, notesRes] = await Promise.all([
    supabase
      .from("collections")
      .select("*")
      .eq("user_id", user.id)
      .order("name", { ascending: true }),
    supabase
      .from("notes")
      .select("collection_id")
      .eq("user_id", user.id)
      .is("deleted_at", null)
      .not("collection_id", "is", null),
  ]);

  if (colsRes.error) {
    return apiError("DB_ERROR", "Failed to load collections.", 500, undefined, req);
  }

  const countMap = new Map<string, number>();
  for (const row of (notesRes.data ?? []) as Array<{ collection_id: string | null }>) {
    if (row.collection_id) {
      countMap.set(row.collection_id, (countMap.get(row.collection_id) ?? 0) + 1);
    }
  }

  const collections = ((colsRes.data ?? []) as DbCollectionRow[]).map((c) =>
    mapCleanCollection(c, countMap.get(c.id) ?? 0),
  );

  return apiSuccess({ collections }, 200, undefined, req);
}

export async function POST(req: NextRequest) {
  const auth = await authenticateRequest(req);
  if (auth.error) return auth.error;
  const { user, supabase } = auth.ctx;

  const body = await parseJsonBody(req);
  if (body.error) return body.error;

  const parsed = createCollectionSchema.safeParse(body.data);
  if (!parsed.success) {
    return apiError(
      "VALIDATION_ERROR",
      "Invalid collection payload.",
      400,
      parsed.error.flatten(),
      req,
    );
  }

  const insertPayload: Record<string, unknown> = {
    user_id: user.id,
    name: parsed.data.name,
  };
  if (parsed.data.id) insertPayload.id = parsed.data.id;

  const { data, error } = await supabase
    .from("collections")
    .insert(insertPayload)
    .select("*")
    .single();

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
    return apiError("DB_ERROR", "Failed to create collection.", 500, undefined, req);
  }

  return apiSuccess(
    { collection: mapCleanCollection(data as DbCollectionRow, 0) },
    201,
    undefined,
    req,
  );
}
