import { NextRequest } from "next/server";
import type { SearchResultItem } from "@margin/types";
import { buildSearchSnippet } from "@margin/utils";
import { searchQuerySchema } from "@margin/validation";
import { authenticateRequest } from "@/lib/api/auth";
import {
  mapNoteRow,
  type DbCollectionRow,
  type DbNoteBlockRow,
  type DbNoteRow,
} from "@/lib/api/mappers";
import { apiError, apiSuccess, handleCorsPreflight } from "@/lib/api/response";

export function OPTIONS(req: NextRequest) {
  return handleCorsPreflight(req);
}

interface SearchRpcRow {
  note_id: string;
  matched_fields: Array<"title" | "content" | "source" | "collection">;
  snippet: string;
  rank: number;
}

export async function GET(req: NextRequest) {
  const auth = await authenticateRequest(req);
  if (auth.error) return auth.error;
  const { user, supabase } = auth.ctx;

  const rawParams = Object.fromEntries(req.nextUrl.searchParams.entries());
  const parsed = searchQuerySchema.safeParse(rawParams);
  if (!parsed.success) {
    return apiError(
      "VALIDATION_ERROR",
      "Invalid search query.",
      400,
      parsed.error.flatten(),
      req,
    );
  }

  const { q, collectionId, favoritesOnly, limit } = parsed.data;

  // Prefer PostgreSQL GIN-indexed FTS RPC when available
  const rpcRes = await supabase.rpc("search_user_notes", {
    p_user_id: user.id,
    p_query: q,
    p_collection_id: collectionId ?? null,
    p_favorites_only: favoritesOnly,
    p_limit: limit,
  });

  if (!rpcRes.error && Array.isArray(rpcRes.data)) {
    const rpcRows = rpcRes.data as SearchRpcRow[];
    if (rpcRows.length === 0) {
      return apiSuccess({ results: [] }, 200, undefined, req);
    }

    const noteIds = rpcRows.map((r) => r.note_id);
    const [notesRes, blocksRes, collectionsRes] = await Promise.all([
      supabase
        .from("notes")
        .select("*")
        .in("id", noteIds)
        .eq("user_id", user.id)
        .is("deleted_at", null),
      supabase
        .from("note_blocks")
        .select("*")
        .in("note_id", noteIds)
        .is("deleted_at", null)
        .order("position", { ascending: true }),
      supabase.from("collections").select("*").eq("user_id", user.id),
    ]);

    const noteMap = new Map<string, DbNoteRow>();
    for (const n of (notesRes.data ?? []) as DbNoteRow[]) {
      noteMap.set(n.id, n);
    }

    const blocksByNote = new Map<string, DbNoteBlockRow[]>();
    for (const b of (blocksRes.data ?? []) as DbNoteBlockRow[]) {
      const arr = blocksByNote.get(b.note_id) ?? [];
      arr.push(b);
      blocksByNote.set(b.note_id, arr);
    }

    const colMap = new Map<string, string>();
    for (const c of (collectionsRes.data ?? []) as DbCollectionRow[]) {
      colMap.set(c.id, c.name);
    }

    const results: SearchResultItem[] = [];
    for (const row of rpcRows) {
      const noteRow = noteMap.get(row.note_id);
      if (!noteRow) continue;
      const blocks = blocksByNote.get(noteRow.id) ?? [];
      const colName = noteRow.collection_id ? (colMap.get(noteRow.collection_id) ?? null) : null;
      const mappedNote = mapNoteRow(noteRow, { blocks, collectionName: colName });
      results.push({
        note: mappedNote,
        matchedFields: row.matched_fields,
        snippet: buildSearchSnippet(row.snippet || mappedNote.previewText || "", q),
        rank: Number(row.rank),
      });
    }

    return apiSuccess({ results }, 200, undefined, req);
  }

  // Fallback query path when RPC is unavailable (e.g. test harnesses without SQL RPC)
  const qLower = q.toLowerCase();
  let notesQuery = supabase
    .from("notes")
    .select("*")
    .eq("user_id", user.id)
    .is("deleted_at", null)
    .order("updated_at", { ascending: false })
    .limit(500);

  if (collectionId) {
    notesQuery = notesQuery.eq("collection_id", collectionId);
  }
  if (favoritesOnly) {
    notesQuery = notesQuery.eq("is_favorite", true);
  }

  const [notesRes, collectionsRes] = await Promise.all([
    notesQuery,
    supabase.from("collections").select("*").eq("user_id", user.id),
  ]);

  if (notesRes.error) {
    return apiError("DB_ERROR", "Search failed.", 500, undefined, req);
  }

  const notes = (notesRes.data ?? []) as DbNoteRow[];
  if (notes.length === 0) {
    return apiSuccess({ results: [] }, 200, undefined, req);
  }

  const noteIds = notes.map((n) => n.id);
  const { data: blockRows } = await supabase
    .from("note_blocks")
    .select("*")
    .in("note_id", noteIds)
    .is("deleted_at", null)
    .order("position", { ascending: true });

  const blocksByNote = new Map<string, DbNoteBlockRow[]>();
  for (const b of (blockRows ?? []) as DbNoteBlockRow[]) {
    const arr = blocksByNote.get(b.note_id) ?? [];
    arr.push(b);
    blocksByNote.set(b.note_id, arr);
  }

  const colMap = new Map<string, string>();
  for (const c of (collectionsRes.data ?? []) as DbCollectionRow[]) {
    colMap.set(c.id, c.name);
  }

  const results: SearchResultItem[] = [];

  for (const noteRow of notes) {
    const blocks = blocksByNote.get(noteRow.id) ?? [];
    const colName = noteRow.collection_id ? (colMap.get(noteRow.collection_id) ?? null) : null;
    const matchedFields = new Set<"title" | "content" | "source" | "collection">();
    let rank = 0;
    let snippetSource = "";

    if (noteRow.title.toLowerCase().includes(qLower)) {
      matchedFields.add("title");
      rank += 10;
      snippetSource = noteRow.title;
    }

    if (colName && colName.toLowerCase().includes(qLower)) {
      matchedFields.add("collection");
      rank += 4;
    }

    for (const block of blocks) {
      if (block.content.toLowerCase().includes(qLower)) {
        matchedFields.add("content");
        rank += 5;
        if (!snippetSource || matchedFields.has("title")) {
          snippetSource = block.content;
        }
      }
      if (
        (block.source_title && block.source_title.toLowerCase().includes(qLower)) ||
        (block.source_domain && block.source_domain.toLowerCase().includes(qLower))
      ) {
        matchedFields.add("source");
        rank += 3;
        if (!snippetSource) {
          snippetSource = block.source_title || block.source_domain || block.content;
        }
      }
    }

    if (matchedFields.size > 0) {
      const mappedNote = mapNoteRow(noteRow, {
        blocks,
        collectionName: colName,
      });
      results.push({
        note: mappedNote,
        matchedFields: Array.from(matchedFields),
        snippet: buildSearchSnippet(snippetSource || mappedNote.previewText || "", q),
        rank,
      });
    }
  }

  results.sort(
    (a, b) =>
      b.rank - a.rank || b.note.updatedAt.localeCompare(a.note.updatedAt),
  );

  return apiSuccess({ results: results.slice(0, limit) }, 200, undefined, req);
}
