import { NextRequest } from "next/server";
import type { SyncPushResultItem } from "@margin/types";
import { extractDomain } from "@margin/utils";
import { syncPushSchema } from "@margin/validation";
import { authenticateRequest } from "@/lib/api/auth";
import {
  extractJoinedUserId,
  mapCleanCollection,
  mapNoteBlockRow,
  mapNoteRow,
  type DbCollectionRow,
  type DbNoteBlockRow,
  type DbNoteRow,
} from "@/lib/api/mappers";
import { checkRateLimit, getClientRateLimitKey } from "@/lib/api/rate-limit";
import {
  apiError,
  apiSuccess,
  handleCorsPreflight,
  parseJsonBody,
} from "@/lib/api/response";

export function OPTIONS(req: NextRequest) {
  return handleCorsPreflight(req);
}

function encodeSyncCursor(updatedAt: string): string {
  return Buffer.from(JSON.stringify({ since: updatedAt }), "utf8").toString("base64url");
}

function decodeSyncCursor(cursor: string | null): string | null {
  if (!cursor) return null;
  try {
    const raw = Buffer.from(cursor, "base64url").toString("utf8");
    const parsed = JSON.parse(raw) as { since?: string };
    if (parsed.since && !Number.isNaN(Date.parse(parsed.since))) {
      return parsed.since;
    }
    return null;
  } catch {
    return null;
  }
}

export async function GET(req: NextRequest) {
  const auth = await authenticateRequest(req);
  if (auth.error) return auth.error;
  const { user, supabase } = auth.ctx;

  const cursorParam = req.nextUrl.searchParams.get("cursor");
  const since = decodeSyncCursor(cursorParam);

  let notesQuery = supabase
    .from("notes")
    .select("*")
    .eq("user_id", user.id)
    .order("updated_at", { ascending: true })
    .limit(100);

  let collectionsQuery = supabase
    .from("collections")
    .select("*")
    .eq("user_id", user.id)
    .order("updated_at", { ascending: true })
    .limit(100);

  if (since) {
    notesQuery = notesQuery.gt("updated_at", since);
    collectionsQuery = collectionsQuery.gt("updated_at", since);
  }

  const [notesRes, colsRes] = await Promise.all([notesQuery, collectionsQuery]);
  if (notesRes.error || colsRes.error) {
    return apiError("DB_ERROR", "Failed to pull sync changes.", 500, undefined, req);
  }

  const noteRows = (notesRes.data ?? []) as DbNoteRow[];
  const colRows = (colsRes.data ?? []) as DbCollectionRow[];

  // Pull blocks updated since cursor belonging to user's notes (via RLS)
  let blocksQuery = supabase
    .from("note_blocks")
    .select("*")
    .order("updated_at", { ascending: true })
    .limit(300);

  if (since) {
    blocksQuery = blocksQuery.gt("updated_at", since);
  }

  const blocksRes = await blocksQuery;
  if (blocksRes.error) {
    return apiError("DB_ERROR", "Failed to pull block changes.", 500, undefined, req);
  }

  const blockRows = (blocksRes.data ?? []) as DbNoteBlockRow[];
  const serverTime = new Date().toISOString();

  // Advance cursor to max updated_at seen across notes & blocks, or serverTime if none
  let latestTs = since ?? "1970-01-01T00:00:00.000Z";
  for (const n of noteRows) {
    if (n.updated_at > latestTs) latestTs = n.updated_at;
  }
  for (const b of blockRows) {
    if (b.updated_at > latestTs) latestTs = b.updated_at;
  }

  const hasMore = noteRows.length >= 100 || blockRows.length >= 300;
  const nextCursor =
    noteRows.length > 0 || blockRows.length > 0
      ? encodeSyncCursor(latestTs)
      : (cursorParam ?? encodeSyncCursor(serverTime));

  return apiSuccess(
    {
      notes: noteRows.map((n) => mapNoteRow(n)),
      blocks: blockRows.map(mapNoteBlockRow),
      collections: colRows.map((c) => mapCleanCollection(c)),
      cursor: nextCursor,
      hasMore,
      serverTime,
    },
    200,
    undefined,
    req,
  );
}

export async function POST(req: NextRequest) {
  const auth = await authenticateRequest(req);
  if (auth.error) return auth.error;
  const { user, supabase } = auth.ctx;

  const rl = checkRateLimit(
    getClientRateLimitKey(req, "sync-push", user.id),
    60,
    60_000,
  );
  if (!rl.allowed) {
    return apiError(
      "RATE_LIMITED",
      "Too many synchronization batches. Retrying shortly.",
      429,
      { retryAfterSec: rl.retryAfterSec },
      req,
    );
  }

  const body = await parseJsonBody(req);
  if (body.error) return body.error;

  const parsed = syncPushSchema.safeParse(body.data);
  if (!parsed.success) {
    return apiError(
      "VALIDATION_ERROR",
      "Invalid sync batch payload.",
      400,
      parsed.error.flatten(),
      req,
    );
  }

  const results: SyncPushResultItem[] = [];

  for (const op of parsed.data.operations) {
    // 1. Check idempotency table first
    const { data: existingOp } = await supabase
      .from("sync_operations")
      .select("id")
      .eq("user_id", user.id)
      .eq("operation_id", op.operationId)
      .maybeSingle();

    if (existingOp) {
      results.push({
        operationId: op.operationId,
        status: "duplicate",
      });
      continue;
    }

    try {
      const outcome = await processSingleSyncOp(supabase, user.id, op);

      // Record operation in sync_operations for applied/conflict so retries remain idempotent
      if (outcome.status === "applied" || outcome.status === "conflict") {
        await supabase.from("sync_operations").insert({
          user_id: user.id,
          operation_id: op.operationId,
          operation_type: op.operationType,
        });
      }

      results.push(outcome);
    } catch (err) {
      results.push({
        operationId: op.operationId,
        status: "rejected",
        error: err instanceof Error ? err.message : "Failed to apply sync operation.",
      });
    }
  }

  const serverTime = new Date().toISOString();
  return apiSuccess(
    {
      results,
      serverTime,
      cursor: encodeSyncCursor(serverTime),
    },
    200,
    undefined,
    req,
  );
}

async function processSingleSyncOp(
  supabase: Awaited<ReturnType<typeof authenticateRequest>>["ctx"] extends infer C
    ? C extends { supabase: infer S }
      ? S
      : never
    : never,
  userId: string,
  op: {
    operationId: string;
    operationType:
      | "UPSERT_NOTE"
      | "DELETE_NOTE"
      | "RESTORE_NOTE"
      | "UPSERT_BLOCK"
      | "DELETE_BLOCK"
      | "REORDER_BLOCKS";
    payload: {
      note?: {
        id: string;
        title: string;
        collectionId?: string | null;
        isFavorite?: boolean;
        baseRevision?: number;
        createdAt?: string;
        updatedAt?: string;
        deletedAt?: string | null;
      };
      block?: {
        id: string;
        noteId: string;
        type: string;
        content: string;
        formatting?: unknown;
        originalText?: string | null;
        sourceUrl?: string | null;
        sourceTitle?: string | null;
        sourceDomain?: string | null;
        anchorMetadata?: unknown;
        position: number;
        baseRevision?: number;
        createdAt?: string;
        updatedAt?: string;
        deletedAt?: string | null;
      };
      reorder?: {
        noteId: string;
        blockIds: string[];
      };
    };
  },
): Promise<SyncPushResultItem> {
  switch (op.operationType) {
    case "UPSERT_NOTE": {
      const note = op.payload.note;
      if (!note) {
        return { operationId: op.operationId, status: "rejected", error: "Missing note payload." };
      }

      const { data: existing } = await supabase
        .from("notes")
        .select("*")
        .eq("id", note.id)
        .maybeSingle();

      if (existing && existing.user_id !== userId) {
        return { operationId: op.operationId, status: "rejected", error: "Unauthorized note ID." };
      }

      if (!existing) {
        const { data: created, error } = await supabase
          .from("notes")
          .insert({
            id: note.id,
            user_id: userId,
            title: note.title,
            collection_id: note.collectionId ?? null,
            is_favorite: note.isFavorite ?? false,
            revision: 1,
          })
          .select("*")
          .single();

        if (error || !created) {
          return {
            operationId: op.operationId,
            status: "rejected",
            error: error?.message ?? "Failed to insert note.",
          };
        }
        return {
          operationId: op.operationId,
          status: "applied",
          serverNote: mapNoteRow(created as DbNoteRow),
        };
      }

      // Conflict detection: baseRevision provided and lags behind server revision
      if (
        note.baseRevision !== undefined &&
        note.baseRevision > 0 &&
        Number(existing.revision) > note.baseRevision
      ) {
        return {
          operationId: op.operationId,
          status: "conflict",
          serverNote: mapNoteRow(existing as DbNoteRow),
          conflict: {
            entityType: "note",
            entityId: note.id,
            noteId: note.id,
            localRevision: note.baseRevision,
            serverRevision: Number(existing.revision),
            message: "Note was modified on another device.",
          },
        };
      }

      const { data: updated, error } = await supabase
        .from("notes")
        .update({
          title: note.title,
          collection_id:
            note.collectionId !== undefined ? note.collectionId : existing.collection_id,
          is_favorite:
            note.isFavorite !== undefined ? note.isFavorite : existing.is_favorite,
          revision: Number(existing.revision) + 1,
        })
        .eq("id", note.id)
        .eq("user_id", userId)
        .select("*")
        .single();

      if (error || !updated) {
        return {
          operationId: op.operationId,
          status: "rejected",
          error: error?.message ?? "Failed to update note.",
        };
      }
      return {
        operationId: op.operationId,
        status: "applied",
        serverNote: mapNoteRow(updated as DbNoteRow),
      };
    }

    case "DELETE_NOTE": {
      const note = op.payload.note;
      if (!note) {
        return { operationId: op.operationId, status: "rejected", error: "Missing note payload." };
      }
      const { data: existing } = await supabase
        .from("notes")
        .select("*")
        .eq("id", note.id)
        .eq("user_id", userId)
        .maybeSingle();

      if (!existing) {
        return { operationId: op.operationId, status: "applied" };
      }

      const { data: updated } = await supabase
        .from("notes")
        .update({
          deleted_at: note.deletedAt ?? new Date().toISOString(),
          revision: Number(existing.revision) + 1,
        })
        .eq("id", note.id)
        .eq("user_id", userId)
        .select("*")
        .single();

      return {
        operationId: op.operationId,
        status: "applied",
        serverNote: updated ? mapNoteRow(updated as DbNoteRow) : undefined,
      };
    }

    case "RESTORE_NOTE": {
      const note = op.payload.note;
      if (!note) {
        return { operationId: op.operationId, status: "rejected", error: "Missing note payload." };
      }
      const { data: existing } = await supabase
        .from("notes")
        .select("*")
        .eq("id", note.id)
        .eq("user_id", userId)
        .maybeSingle();

      if (!existing) {
        return { operationId: op.operationId, status: "rejected", error: "Note not found." };
      }

      const { data: updated } = await supabase
        .from("notes")
        .update({
          deleted_at: null,
          revision: Number(existing.revision) + 1,
        })
        .eq("id", note.id)
        .eq("user_id", userId)
        .select("*")
        .single();

      return {
        operationId: op.operationId,
        status: "applied",
        serverNote: updated ? mapNoteRow(updated as DbNoteRow) : undefined,
      };
    }

    case "UPSERT_BLOCK": {
      const block = op.payload.block;
      if (!block) {
        return { operationId: op.operationId, status: "rejected", error: "Missing block payload." };
      }

      const { data: parentNote } = await supabase
        .from("notes")
        .select("id, user_id, deleted_at")
        .eq("id", block.noteId)
        .eq("user_id", userId)
        .maybeSingle();

      if (!parentNote) {
        return {
          operationId: op.operationId,
          status: "rejected",
          error: "Parent note not found or unauthorized.",
        };
      }

      const { data: existingBlock } = await supabase
        .from("note_blocks")
        .select("*")
        .eq("id", block.id)
        .maybeSingle();

      if (!existingBlock) {
        const { data: created, error } = await supabase
          .from("note_blocks")
          .insert({
            id: block.id,
            note_id: block.noteId,
            type: block.type,
            content: block.content,
            formatting: block.formatting ?? null,
            original_text:
              block.originalText ?? (block.type === "highlight" ? block.content : null),
            source_url: block.sourceUrl ?? null,
            source_title: block.sourceTitle ?? null,
            source_domain:
              block.sourceDomain ?? extractDomain(block.sourceUrl ?? null),
            anchor_metadata: block.anchorMetadata ?? null,
            position: block.position,
            revision: 1,
          })
          .select("*")
          .single();

        if (error || !created) {
          return {
            operationId: op.operationId,
            status: "rejected",
            error: error?.message ?? "Failed to create block.",
          };
        }

        return {
          operationId: op.operationId,
          status: "applied",
          serverBlock: mapNoteBlockRow(created as DbNoteBlockRow),
        };
      }

      if (existingBlock.note_id !== block.noteId) {
        return { operationId: op.operationId, status: "rejected", error: "Block parent mismatch." };
      }

      if (
        block.baseRevision !== undefined &&
        block.baseRevision > 0 &&
        Number(existingBlock.revision) > block.baseRevision
      ) {
        return {
          operationId: op.operationId,
          status: "conflict",
          serverBlock: mapNoteBlockRow(existingBlock as DbNoteBlockRow),
          conflict: {
            entityType: "block",
            entityId: block.id,
            noteId: block.noteId,
            localRevision: block.baseRevision,
            serverRevision: Number(existingBlock.revision),
            message: "Block was edited on another device.",
          },
        };
      }

      const { data: updated, error } = await supabase
        .from("note_blocks")
        .update({
          type: block.type,
          content: block.content,
          formatting: block.formatting ?? existingBlock.formatting,
          position: block.position,
          revision: Number(existingBlock.revision) + 1,
        })
        .eq("id", block.id)
        .select("*")
        .single();

      if (error || !updated) {
        return {
          operationId: op.operationId,
          status: "rejected",
          error: error?.message ?? "Failed to update block.",
        };
      }

      return {
        operationId: op.operationId,
        status: "applied",
        serverBlock: mapNoteBlockRow(updated as DbNoteBlockRow),
      };
    }

    case "DELETE_BLOCK": {
      const block = op.payload.block;
      if (!block) {
        return { operationId: op.operationId, status: "rejected", error: "Missing block payload." };
      }

      const { data: existingBlock } = await supabase
        .from("note_blocks")
        .select("id, revision, note_id, notes!inner(user_id)")
        .eq("id", block.id)
        .maybeSingle();

      if (
        !existingBlock ||
        extractJoinedUserId(existingBlock.notes) !== userId
      ) {
        return { operationId: op.operationId, status: "applied" };
      }

      const { data: updated } = await supabase
        .from("note_blocks")
        .update({
          deleted_at: block.deletedAt ?? new Date().toISOString(),
          revision: Number(existingBlock.revision) + 1,
        })
        .eq("id", block.id)
        .select("*")
        .single();

      return {
        operationId: op.operationId,
        status: "applied",
        serverBlock: updated ? mapNoteBlockRow(updated as DbNoteBlockRow) : undefined,
      };
    }

    case "REORDER_BLOCKS": {
      const reorder = op.payload.reorder;
      if (!reorder) {
        return { operationId: op.operationId, status: "rejected", error: "Missing reorder payload." };
      }
      const { error } = await supabase.rpc("reorder_note_blocks", {
        p_note_id: reorder.noteId,
        p_user_id: userId,
        p_block_ids: reorder.blockIds,
      });

      if (error) {
        return {
          operationId: op.operationId,
          status: "rejected",
          error: error.message,
        };
      }
      return { operationId: op.operationId, status: "applied" };
    }
  }
}
