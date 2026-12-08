import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

// In-memory relational database harness simulating Supabase Postgres + RLS + RPC
interface MemDb {
  collections: Array<Record<string, unknown>>;
  notes: Array<Record<string, unknown>>;
  note_blocks: Array<Record<string, unknown>>;
  shares: Array<Record<string, unknown>>;
  sync_operations: Array<Record<string, unknown>>;
}

const memDb: MemDb = {
  collections: [],
  notes: [],
  note_blocks: [],
  shares: [],
  sync_operations: [],
};

let activeAuthUser: { id: string; email: string } | null = null;
let idCounter = 1;

function nextIso() {
  idCounter += 1;
  return new Date(Date.UTC(2026, 0, 1, 0, 0, idCounter)).toISOString();
}

function makeQueryBuilder(table: keyof MemDb, enforceOwnerId: string | null) {
  let filters: Array<(row: Record<string, unknown>) => boolean> = [];
  let orderBy: { col: string; asc: boolean } | null = null;
  let rangeBounds: [number, number] | null = null;
  let limitCount: number | null = null;
  let pendingInsert: Array<Record<string, unknown>> | null = null;
  let pendingUpdate: Record<string, unknown> | null = null;
  let pendingDelete = false;
  let selectCols = "*";

  const applyRlsRead = (row: Record<string, unknown>): boolean => {
    if (!enforceOwnerId) return true;
    if (table === "collections" || table === "notes" || table === "sync_operations") {
      return row.user_id === enforceOwnerId;
    }
    if (table === "note_blocks") {
      const parent = memDb.notes.find((n) => n.id === row.note_id);
      return parent?.user_id === enforceOwnerId;
    }
    if (table === "shares") {
      const parent = memDb.notes.find((n) => n.id === row.note_id);
      return parent?.user_id === enforceOwnerId;
    }
    return true;
  };

  const enrichJoins = (row: Record<string, unknown>): Record<string, unknown> => {
    if (selectCols.includes("notes!inner") && (table === "note_blocks" || table === "shares")) {
      const parent = memDb.notes.find((n) => n.id === row.note_id);
      return {
        ...row,
        notes: parent ? { user_id: parent.user_id } : null,
      };
    }
    return { ...row };
  };

  const execute = (singleMode: "many" | "single" | "maybe") => {
    const rowsRef = memDb[table];

    if (pendingInsert) {
      const inserted: Array<Record<string, unknown>> = [];
      for (const item of pendingInsert) {
        if (table === "collections") {
          const dup = rowsRef.some(
            (r) =>
              r.user_id === item.user_id &&
              String(r.name).toLowerCase() === String(item.name).toLowerCase(),
          );
          if (dup) {
            return { data: null, error: { code: "23505", message: "Duplicate" }, count: 0 };
          }
        }
        if (table === "sync_operations") {
          const dup = rowsRef.some(
            (r) => r.user_id === item.user_id && r.operation_id === item.operation_id,
          );
          if (dup) {
            return { data: null, error: { code: "23505", message: "Duplicate op" }, count: 0 };
          }
        }
        const now = nextIso();
        const record: Record<string, unknown> = {
          id: item.id ?? `00000000-0000-4000-8000-${String(idCounter++).padStart(12, "0")}`,
          revision: 1,
          deleted_at: null,
          ...(table === "shares" ? { expires_at: null, revoked_at: null } : {}),
          created_at: now,
          updated_at: now,
          ...item,
        };
        rowsRef.push(record);
        inserted.push(enrichJoins(record));
      }
      if (singleMode === "single" || singleMode === "maybe") {
        return { data: inserted[0] ?? null, error: null, count: inserted.length };
      }
      return { data: inserted, error: null, count: inserted.length };
    }

    let matched = rowsRef.filter((r) => applyRlsRead(r) && filters.every((fn) => fn(r)));

    if (pendingUpdate) {
      const updatedRows: Array<Record<string, unknown>> = [];
      for (const r of matched) {
        Object.assign(r, pendingUpdate, { updated_at: nextIso() });
        if (table === "note_blocks") {
          const parent = memDb.notes.find((n) => n.id === r.note_id);
          if (parent) parent.updated_at = nextIso();
        }
        updatedRows.push(enrichJoins(r));
      }
      if (singleMode === "single" || singleMode === "maybe") {
        return { data: updatedRows[0] ?? null, error: null, count: updatedRows.length };
      }
      return { data: updatedRows, error: null, count: updatedRows.length };
    }

    if (pendingDelete) {
      const deletedIds = new Set(matched.map((r) => r.id));
      const deletedCopy = matched.map((r) => ({ ...r }));
      memDb[table] = rowsRef.filter((r) => !deletedIds.has(r.id)) as never;
      if (table === "collections") {
        for (const n of memDb.notes) {
          if (deletedIds.has(n.collection_id)) {
            n.collection_id = null;
          }
        }
      }
      if (table === "notes") {
        memDb.note_blocks = memDb.note_blocks.filter((b) => !deletedIds.has(b.note_id));
        memDb.shares = memDb.shares.filter((s) => !deletedIds.has(s.note_id));
      }
      if (singleMode === "single" || singleMode === "maybe") {
        return { data: deletedCopy[0] ?? null, error: null, count: deletedCopy.length };
      }
      return { data: deletedCopy, error: null, count: deletedCopy.length };
    }

    if (orderBy) {
      const { col, asc } = orderBy;
      matched = [...matched].sort((a, b) => {
        const av = a[col];
        const bv = b[col];
        if (typeof av === "number" && typeof bv === "number") {
          return asc ? av - bv : bv - av;
        }
        return asc
          ? String(av ?? "").localeCompare(String(bv ?? ""))
          : String(bv ?? "").localeCompare(String(av ?? ""));
      });
    }

    const totalCount = matched.length;
    if (rangeBounds) {
      matched = matched.slice(rangeBounds[0], rangeBounds[1] + 1);
    } else if (limitCount !== null) {
      matched = matched.slice(0, limitCount);
    }

    const resultRows = matched.map(enrichJoins);
    if (singleMode === "single") {
      if (!resultRows[0]) {
        return { data: null, error: { code: "PGRST116", message: "Not found" }, count: 0 };
      }
      return { data: resultRows[0], error: null, count: totalCount };
    }
    if (singleMode === "maybe") {
      return { data: resultRows[0] ?? null, error: null, count: totalCount };
    }
    return { data: resultRows, error: null, count: totalCount };
  };

  const builder = {
    select(cols = "*") {
      selectCols = cols;
      return builder;
    },
    insert(payload: Record<string, unknown> | Array<Record<string, unknown>>) {
      pendingInsert = Array.isArray(payload) ? payload : [payload];
      return builder;
    },
    update(payload: Record<string, unknown>) {
      pendingUpdate = payload;
      return builder;
    },
    delete() {
      pendingDelete = true;
      return builder;
    },
    eq(col: string, val: unknown) {
      filters.push((r) => r[col] === val);
      return builder;
    },
    in(col: string, vals: unknown[]) {
      const set = new Set(vals);
      filters.push((r) => set.has(r[col]));
      return builder;
    },
    is(col: string, val: unknown) {
      filters.push((r) => (r[col] ?? null) === val);
      return builder;
    },
    not(col: string, op: string, val: unknown) {
      if (op === "is" && val === null) {
        filters.push((r) => r[col] !== null && r[col] !== undefined);
      }
      return builder;
    },
    gt(col: string, val: unknown) {
      filters.push((r) => String(r[col] ?? "") > String(val ?? ""));
      return builder;
    },
    order(col: string, opts?: { ascending?: boolean }) {
      orderBy = { col, asc: opts?.ascending ?? true };
      return builder;
    },
    range(from: number, to: number) {
      rangeBounds = [from, to];
      return builder;
    },
    limit(n: number) {
      limitCount = n;
      return builder;
    },
    single() {
      return Promise.resolve(execute("single"));
    },
    maybeSingle() {
      return Promise.resolve(execute("maybe"));
    },
    then<TResult1 = unknown, TResult2 = never>(
      onfulfilled?: ((value: unknown) => TResult1 | PromiseLike<TResult1>) | null,
      onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
    ) {
      return Promise.resolve(execute("many")).then(onfulfilled, onrejected);
    },
  };

  return builder;
}

function makeFakeSupabase(userId: string | null) {
  return {
    auth: {
      getUser: async () =>
        activeAuthUser
          ? { data: { user: activeAuthUser }, error: null }
          : { data: { user: null }, error: { message: "No user" } },
    },
    from: (table: keyof MemDb) => makeQueryBuilder(table, userId),
    rpc: async (fnName: string, args: Record<string, unknown>) => {
      if (fnName === "reorder_note_blocks") {
        const noteId = args.p_note_id as string;
        const pUserId = args.p_user_id as string;
        const blockIds = args.p_block_ids as string[];
        const note = memDb.notes.find((n) => n.id === noteId && !n.deleted_at);
        if (!note || note.user_id !== pUserId) {
          return { data: null, error: { code: "42501", message: "Unauthorized" } };
        }
        blockIds.forEach((bId, idx) => {
          const blk = memDb.note_blocks.find(
            (b) => b.id === bId && b.note_id === noteId && !b.deleted_at,
          );
          if (blk) {
            blk.position = idx;
            blk.revision = Number(blk.revision) + 1;
            blk.updated_at = nextIso();
          }
        });
        const updatedBlocks = memDb.note_blocks
          .filter((b) => b.note_id === noteId && !b.deleted_at)
          .sort((a, b) => Number(a.position) - Number(b.position));
        return { data: updatedBlocks, error: null };
      }
      return { data: null, error: { message: "Unknown RPC" } };
    },
  };
}

vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: async () => makeFakeSupabase(activeAuthUser?.id ?? null),
  createBearerSupabaseClient: () => makeFakeSupabase(activeAuthUser?.id ?? null),
  createServiceRoleSupabaseClient: () => makeFakeSupabase(null),
}));

import { GET as listNotes, POST as createNote } from "../../apps/web/app/api/notes/route";
import {
  DELETE as softDeleteNote,
  GET as getNote,
  PATCH as patchNote,
} from "../../apps/web/app/api/notes/[id]/route";
import { POST as restoreNote } from "../../apps/web/app/api/notes/[id]/restore/route";
import { DELETE as permDeleteNote } from "../../apps/web/app/api/notes/[id]/permanent/route";
import { POST as createBlock } from "../../apps/web/app/api/notes/[id]/blocks/route";
import { POST as reorderBlocks } from "../../apps/web/app/api/notes/[id]/reorder/route";
import {
  GET as listCollections,
  POST as createCollection,
} from "../../apps/web/app/api/collections/route";
import { DELETE as deleteCollection } from "../../apps/web/app/api/collections/[id]/route";
import { GET as searchNotes } from "../../apps/web/app/api/search/route";
import { POST as createShare } from "../../apps/web/app/api/notes/[id]/share/route";
import { DELETE as revokeShare } from "../../apps/web/app/api/shares/[id]/route";
import { GET as getSharedNote } from "../../apps/web/app/api/shared/[token]/route";
import { GET as pullSync, POST as pushSync } from "../../apps/web/app/api/sync/route";

function reqJson(url: string, method = "GET", body?: unknown): NextRequest {
  return new NextRequest(url, {
    method,
    headers: {
      "Content-Type": "application/json",
      host: "localhost:3000",
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

describe("API Route Integration Tests", () => {
  const USER_A = { id: "11111111-1111-4111-8111-111111111111", email: "a@margin.test" };
  const USER_B = { id: "22222222-2222-4222-8222-222222222222", email: "b@margin.test" };

  beforeEach(() => {
    memDb.collections = [];
    memDb.notes = [];
    memDb.note_blocks = [];
    memDb.shares = [];
    memDb.sync_operations = [];
    activeAuthUser = USER_A;
  });

  it("rejects unauthenticated access to protected note endpoints", async () => {
    activeAuthUser = null;
    const res = await listNotes(reqJson("http://localhost:3000/api/notes"));
    expect(res.status).toBe(401);
  });

  it("supports collections CRUD and moves notes to unorganized when collection is deleted", async () => {
    const colRes = await createCollection(
      reqJson("http://localhost:3000/api/collections", "POST", {
        name: "System Design",
      }),
    );
    expect(colRes.status).toBe(201);
    const colJson = await colRes.json();
    const colId = colJson.data.collection.id as string;

    const noteRes = await createNote(
      reqJson("http://localhost:3000/api/notes", "POST", {
        title: "Consensus Algorithms",
        collectionId: colId,
      }),
    );
    expect(noteRes.status).toBe(201);
    const noteId = (await noteRes.json()).data.note.id as string;

    const delColRes = await deleteCollection(
      reqJson(`http://localhost:3000/api/collections/${colId}`, "DELETE"),
      { params: Promise.resolve({ id: colId }) },
    );
    expect(delColRes.status).toBe(200);

    const noteAfter = await getNote(
      reqJson(`http://localhost:3000/api/notes/${noteId}`),
      { params: Promise.resolve({ id: noteId }) },
    );
    expect(noteAfter.status).toBe(200);
    const noteAfterJson = await noteAfter.json();
    expect(noteAfterJson.data.note.collectionId).toBeNull();

    const colsList = await listCollections(reqJson("http://localhost:3000/api/collections"));
    expect((await colsList.json()).data.collections).toHaveLength(0);
  });

  it("enforces ownership isolation across users", async () => {
    const noteRes = await createNote(
      reqJson("http://localhost:3000/api/notes", "POST", { title: "Private Note" }),
    );
    const noteId = (await noteRes.json()).data.note.id as string;

    // Switch to User B
    activeAuthUser = USER_B;
    const otherGet = await getNote(
      reqJson(`http://localhost:3000/api/notes/${noteId}`),
      { params: Promise.resolve({ id: noteId }) },
    );
    expect(otherGet.status).toBe(404);

    const otherPatch = await patchNote(
      reqJson(`http://localhost:3000/api/notes/${noteId}`, "PATCH", { title: "Hacked" }),
      { params: Promise.resolve({ id: noteId }) },
    );
    expect(otherPatch.status).toBe(404);
  });

  it("supports block creation, reordering, search, and soft/permanent trash", async () => {
    const noteRes = await createNote(
      reqJson("http://localhost:3000/api/notes", "POST", { title: "Raft Notes" }),
    );
    const noteId = (await noteRes.json()).data.note.id as string;

    const b1Res = await createBlock(
      reqJson(`http://localhost:3000/api/notes/${noteId}/blocks`, "POST", {
        type: "highlight",
        content: "Leader election uses randomized election timeouts.",
        sourceUrl: "https://raft.github.io/raft.pdf",
        sourceTitle: "In Search of an Understandable Consensus Algorithm",
        sourceDomain: "raft.github.io",
      }),
      { params: Promise.resolve({ id: noteId }) },
    );
    expect(b1Res.status).toBe(201);
    const b1Id = (await b1Res.json()).data.block.id as string;

    const b2Res = await createBlock(
      reqJson(`http://localhost:3000/api/notes/${noteId}/blocks`, "POST", {
        type: "thought",
        content: "Compare with Paxos leader lease.",
      }),
      { params: Promise.resolve({ id: noteId }) },
    );
    const b2Id = (await b2Res.json()).data.block.id as string;

    // Reorder: b2 first, b1 second
    const reorderRes = await reorderBlocks(
      reqJson(`http://localhost:3000/api/notes/${noteId}/reorder`, "POST", {
        blockIds: [b2Id, b1Id],
      }),
      { params: Promise.resolve({ id: noteId }) },
    );
    expect(reorderRes.status).toBe(200);
    const reordered = (await reorderRes.json()).data.blocks as Array<{ id: string }>;
    expect(reordered.map((b) => b.id)).toEqual([b2Id, b1Id]);

    // Search by content & source domain
    const searchRes = await searchNotes(
      reqJson("http://localhost:3000/api/search?q=randomized"),
    );
    expect(searchRes.status).toBe(200);
    const searchJson = await searchRes.json();
    expect(searchJson.data.results).toHaveLength(1);
    expect(searchJson.data.results[0].note.id).toBe(noteId);

    // Move to trash -> excluded from normal list -> restore -> permanent delete
    await softDeleteNote(
      reqJson(`http://localhost:3000/api/notes/${noteId}`, "DELETE"),
      { params: Promise.resolve({ id: noteId }) },
    );
    const activeList = await listNotes(reqJson("http://localhost:3000/api/notes?filter=all"));
    expect((await activeList.json()).data.notes).toHaveLength(0);

    const trashList = await listNotes(reqJson("http://localhost:3000/api/notes?filter=trash"));
    expect((await trashList.json()).data.notes).toHaveLength(1);

    await restoreNote(
      reqJson(`http://localhost:3000/api/notes/${noteId}/restore`, "POST"),
      { params: Promise.resolve({ id: noteId }) },
    );
    const restoredList = await listNotes(reqJson("http://localhost:3000/api/notes?filter=all"));
    expect((await restoredList.json()).data.notes).toHaveLength(1);

    await permDeleteNote(
      reqJson(`http://localhost:3000/api/notes/${noteId}/permanent`, "DELETE"),
      { params: Promise.resolve({ id: noteId }) },
    );
    const afterPerm = await listNotes(reqJson("http://localhost:3000/api/notes?filter=trash"));
    expect((await afterPerm.json()).data.notes).toHaveLength(0);
  });

  it("creates, reads unauthenticated, and revokes sharing links", async () => {
    const noteRes = await createNote(
      reqJson("http://localhost:3000/api/notes", "POST", { title: "Public Spec" }),
    );
    const noteId = (await noteRes.json()).data.note.id as string;

    await createBlock(
      reqJson(`http://localhost:3000/api/notes/${noteId}/blocks`, "POST", {
        type: "highlight",
        content: "Shared knowledge block",
        sourceUrl: "https://example.com/spec",
      }),
      { params: Promise.resolve({ id: noteId }) },
    );

    const shareRes = await createShare(
      reqJson(`http://localhost:3000/api/notes/${noteId}/share`, "POST", {}),
      { params: Promise.resolve({ id: noteId }) },
    );
    expect(shareRes.status).toBe(201);
    const shareJson = await shareRes.json();
    const token = shareJson.data.token as string;
    const shareId = shareJson.data.share.id as string;

    // Unauthenticated public read succeeds
    activeAuthUser = null;
    const pubRes = await getSharedNote(
      reqJson(`http://localhost:3000/api/shared/${token}`),
      { params: Promise.resolve({ token }) },
    );
    expect(pubRes.status).toBe(200);
    const pubJson = await pubRes.json();
    expect(pubJson.data.sharedNote.title).toBe("Public Spec");
    expect(pubJson.data.sharedNote.blocks).toHaveLength(1);

    // Owner revokes link
    activeAuthUser = USER_A;
    const revRes = await revokeShare(
      reqJson(`http://localhost:3000/api/shares/${shareId}`, "DELETE"),
      { params: Promise.resolve({ id: shareId }) },
    );
    expect(revRes.status).toBe(200);

    // Public read now fails with 404
    activeAuthUser = null;
    const pubAfterRevoke = await getSharedNote(
      reqJson(`http://localhost:3000/api/shared/${token}`),
      { params: Promise.resolve({ token }) },
    );
    expect(pubAfterRevoke.status).toBe(404);

    // Expired link fails with 410
    activeAuthUser = USER_A;
    const expShareRes = await createShare(
      reqJson(`http://localhost:3000/api/notes/${noteId}/share`, "POST", {
        expiresInDays: 7,
      }),
      { params: Promise.resolve({ id: noteId }) },
    );
    const expJson = await expShareRes.json();
    const expToken = expJson.data.token as string;
    const expShareId = expJson.data.share.id as string;
    const expRow = memDb.shares.find((s) => s.id === expShareId);
    if (expRow) {
      expRow.expires_at = new Date(Date.now() - 60_000).toISOString();
    }

    activeAuthUser = null;
    const pubAfterExpire = await getSharedNote(
      reqJson(`http://localhost:3000/api/shared/${expToken}`),
      { params: Promise.resolve({ token: expToken }) },
    );
    expect(pubAfterExpire.status).toBe(410);
  });

  it("handles idempotent sync retries and detects revision conflicts without overwriting", async () => {
    const noteId = "33333333-3333-4333-8333-333333333333";
    const blockId = "44444444-4444-4444-8444-444444444444";
    const op1 = "55555555-5555-4555-8555-555555555555";
    const op2 = "66666666-6666-4666-8666-666666666666";

    const syncPayload = {
      operations: [
        {
          operationId: op1,
          operationType: "UPSERT_NOTE",
          payload: { note: { id: noteId, title: "Synced Note", baseRevision: 0 } },
        },
        {
          operationId: op2,
          operationType: "UPSERT_BLOCK",
          payload: {
            block: {
              id: blockId,
              noteId,
              type: "highlight",
              content: "Offline captured highlight",
              sourceUrl: "https://example.com/post",
              position: 0,
              baseRevision: 0,
            },
          },
        },
      ],
    };

    const firstPush = await pushSync(
      reqJson("http://localhost:3000/api/sync", "POST", syncPayload),
    );
    expect(firstPush.status).toBe(200);
    const firstJson = await firstPush.json();
    expect(firstJson.data.results.map((r: { status: string }) => r.status)).toEqual([
      "applied",
      "applied",
    ]);

    // Retrying identical operationIds returns duplicate and does NOT duplicate blocks
    const retryPush = await pushSync(
      reqJson("http://localhost:3000/api/sync", "POST", syncPayload),
    );
    const retryJson = await retryPush.json();
    expect(retryJson.data.results.map((r: { status: string }) => r.status)).toEqual([
      "duplicate",
      "duplicate",
    ]);
    expect(memDb.note_blocks.filter((b) => b.note_id === noteId)).toHaveLength(1);

    // Server edits note (revision becomes 2)
    await patchNote(
      reqJson(`http://localhost:3000/api/notes/${noteId}`, "PATCH", {
        title: "Server Edited Title",
      }),
      { params: Promise.resolve({ id: noteId }) },
    );

    // Client pushes stale edit with baseRevision: 1 -> conflict reported, server title preserved
    const conflictPush = await pushSync(
      reqJson("http://localhost:3000/api/sync", "POST", {
        operations: [
          {
            operationId: "77777777-7777-4777-8777-777777777777",
            operationType: "UPSERT_NOTE",
            payload: {
              note: { id: noteId, title: "Stale Client Title", baseRevision: 1 },
            },
          },
        ],
      }),
    );
    const conflictJson = await conflictPush.json();
    expect(conflictJson.data.results[0].status).toBe("conflict");
    expect(memDb.notes.find((n) => n.id === noteId)?.title).toBe("Server Edited Title");

    // Incremental pull returns note and block
    const pullRes = await pullSync(reqJson("http://localhost:3000/api/sync"));
    expect(pullRes.status).toBe(200);
    const pullJson = await pullRes.json();
    expect(pullJson.data.notes).toHaveLength(1);
    expect(pullJson.data.blocks).toHaveLength(1);
  });
});
