import { NextRequest } from "next/server";
import { createNoteSchema, notesQuerySchema } from "@margin/validation";
import { authenticateRequest } from "@/lib/api/auth";
import {
  mapNoteRow,
  type DbCollectionRow,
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

export async function GET(req: NextRequest) {
  const auth = await authenticateRequest(req);
  if (auth.error) return auth.error;
  const { user, supabase } = auth.ctx;

  const rawParams = Object.fromEntries(req.nextUrl.searchParams.entries());
  const parsed = notesQuerySchema.safeParse(rawParams);
  if (!parsed.success) {
    return apiError(
      "VALIDATION_ERROR",
      "Invalid query parameters.",
      400,
      parsed.error.flatten(),
      req,
    );
  }

  const { filter, collectionId, sort, limit, offset } = parsed.data;

  let query = supabase
    .from("notes")
    .select("*", { count: "exact" })
    .eq("user_id", user.id);

  if (filter === "trash") {
    query = query.not("deleted_at", "is", null);
  } else {
    query = query.is("deleted_at", null);
  }

  if (filter === "favorites") {
    query = query.eq("is_favorite", true);
  }

  if (collectionId) {
    query = query.eq("collection_id", collectionId);
  }

  if (filter === "shared") {
    const { data: shareRows } = await supabase
      .from("shares")
      .select("note_id, expires_at, revoked_at")
      .is("revoked_at", null);

    const nowMs = Date.now();
    const activeNoteIds = Array.from(
      new Set(
        (shareRows ?? [])
          .filter((s) => !s.expires_at || new Date(s.expires_at).getTime() > nowMs)
          .map((s) => s.note_id as string),
      ),
    );
    if (activeNoteIds.length === 0) {
      return apiSuccess({ notes: [], total: 0 }, 200, { total: 0, limit, offset }, req);
    }
    query = query.in("id", activeNoteIds);
  }

  switch (sort) {
    case "recently_created":
      query = query.order("created_at", { ascending: false });
      break;
    case "title_asc":
      query = query.order("title", { ascending: true });
      break;
    case "oldest_first":
      query = query.order("created_at", { ascending: true });
      break;
    case "recently_updated":
    default:
      query = query.order("updated_at", { ascending: false });
      break;
  }

  const effectiveLimit = filter === "recent" ? Math.min(limit, 20) : limit;
  query = query.range(offset, offset + effectiveLimit - 1);

  const { data: noteRows, count, error } = await query;
  if (error) {
    return apiError("DB_ERROR", "Failed to load notes.", 500, undefined, req);
  }

  const notes = (noteRows ?? []) as DbNoteRow[];
  const noteIds = notes.map((n) => n.id);

  const [blocksRes, collectionsRes, sharesRes] = await Promise.all([
    noteIds.length > 0
      ? supabase
          .from("note_blocks")
          .select("*")
          .in("note_id", noteIds)
          .is("deleted_at", null)
          .order("position", { ascending: true })
      : Promise.resolve({ data: [] }),
    supabase.from("collections").select("*").eq("user_id", user.id),
    noteIds.length > 0
      ? supabase
          .from("shares")
          .select("note_id, expires_at, revoked_at")
          .in("note_id", noteIds)
          .is("revoked_at", null)
      : Promise.resolve({ data: [] }),
  ]);

  const blocksByNote = new Map<string, DbNoteBlockRow[]>();
  for (const b of (blocksRes.data ?? []) as DbNoteBlockRow[]) {
    const arr = blocksByNote.get(b.note_id) ?? [];
    arr.push(b);
    blocksByNote.set(b.note_id, arr);
  }

  const collectionNames = new Map<string, string>();
  for (const c of (collectionsRes.data ?? []) as DbCollectionRow[]) {
    collectionNames.set(c.id, c.name);
  }

  const activeSharedSet = new Set<string>();
  const nowMs = Date.now();
  for (const s of (sharesRes.data ?? []) as Array<{
    note_id: string;
    expires_at: string | null;
    revoked_at: string | null;
  }>) {
    if (!s.revoked_at && (!s.expires_at || new Date(s.expires_at).getTime() > nowMs)) {
      activeSharedSet.add(s.note_id);
    }
  }

  const mapped = notes.map((n) =>
    mapNoteRow(n, {
      blocks: blocksByNote.get(n.id) ?? [],
      collectionName: n.collection_id ? (collectionNames.get(n.collection_id) ?? null) : null,
      hasActiveShare: activeSharedSet.has(n.id),
    }),
  );

  return apiSuccess(
    { notes: mapped, total: count ?? mapped.length },
    200,
    { total: count ?? mapped.length, limit: effectiveLimit, offset },
    req,
  );
}

export async function POST(req: NextRequest) {
  const auth = await authenticateRequest(req);
  if (auth.error) return auth.error;
  const { user, supabase } = auth.ctx;

  const body = await parseJsonBody(req);
  if (body.error) return body.error;

  const parsed = createNoteSchema.safeParse(body.data);
  if (!parsed.success) {
    return apiError(
      "VALIDATION_ERROR",
      "Invalid note payload.",
      400,
      parsed.error.flatten(),
      req,
    );
  }

  const { id, title, collectionId, isFavorite } = parsed.data;

  if (collectionId) {
    const { data: col } = await supabase
      .from("collections")
      .select("id")
      .eq("id", collectionId)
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

  const insertPayload: Record<string, unknown> = {
    user_id: user.id,
    title,
    collection_id: collectionId ?? null,
    is_favorite: isFavorite ?? false,
  };
  if (id) insertPayload.id = id;

  const { data: created, error } = await supabase
    .from("notes")
    .insert(insertPayload)
    .select("*")
    .single();

  if (error || !created) {
    return apiError("DB_ERROR", "Failed to create note.", 500, undefined, req);
  }

  return apiSuccess(
    { note: mapNoteRow(created as DbNoteRow, { blocks: [] }) },
    201,
    undefined,
    req,
  );
}
