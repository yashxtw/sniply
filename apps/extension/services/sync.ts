import { MarginApiClient, MarginApiError } from "@margin/api-client";
import type {
  Note,
  NoteBlock,
  QueuedSyncOperation,
  SyncConflict,
  SyncOperationPayload,
  SyncOperationType,
} from "@margin/types";
import {
  calculateBackoffMs,
  createConflictPreservedCopy,
  deduplicateQueuedOperations,
  generateUuid,
  isPermanentHttpError,
} from "@margin/utils";
import { getApiBaseUrl, getValidAccessToken } from "./auth";
import {
  getActiveNoteId,
  getAuthSession,
  getConflicts,
  getStoredNotes,
  getSyncCursor,
  getSyncQueue,
  setActiveNoteId,
  setConflicts,
  setIsSynchronizing,
  setLastSyncedAt,
  setLastSyncError,
  setStoredNotes,
  setSyncCursor,
  setSyncQueue,
} from "./storage";

export const SYNC_ALARM_NAME = "margin-sync-retry";
const MAX_RETRY_ATTEMPTS = 8;
let activeSyncPromise: Promise<void> | null = null;

function createExtensionApiClient(): MarginApiClient {
  return new MarginApiClient({
    baseUrl: getApiBaseUrl(),
    getAccessToken: getValidAccessToken,
  });
}

export async function enqueueSyncOperation(
  operationType: SyncOperationType,
  payload: SyncOperationPayload,
): Promise<void> {
  const session = await getAuthSession();
  // Guest notes stay purely local until user logs in and chooses to import them
  if (!session) return;

  const queue = await getSyncQueue();
  const nextOp: QueuedSyncOperation = {
    operationId: generateUuid(),
    operationType,
    payload,
    createdAt: new Date().toISOString(),
    attempts: 0,
    nextRetryAt: 0,
  };
  await setSyncQueue(deduplicateQueuedOperations([...queue, nextOp]));
}

export async function scheduleRetryAlarm(delayMs: number): Promise<void> {
  if (!chrome.alarms) return;
  const delayInMinutes = Math.max(0.5, delayMs / 60_000);
  await chrome.alarms.create(SYNC_ALARM_NAME, { delayInMinutes });
}

export async function ensurePeriodicSyncAlarm(): Promise<void> {
  if (!chrome.alarms) return;
  const existing = await chrome.alarms.get(SYNC_ALARM_NAME);
  if (!existing) {
    await chrome.alarms.create(SYNC_ALARM_NAME, { periodInMinutes: 5 });
  }
}

export async function runSyncCycle(options?: { force?: boolean }): Promise<void> {
  if (activeSyncPromise) {
    return activeSyncPromise;
  }

  activeSyncPromise = executeSyncCycle(options).finally(() => {
    activeSyncPromise = null;
  });
  return activeSyncPromise;
}

async function executeSyncCycle(options?: { force?: boolean }): Promise<void> {
  const session = await getAuthSession();
  if (!session) return;

  if (typeof navigator !== "undefined" && !navigator.onLine) {
    return;
  }

  await setIsSynchronizing(true);
  await setLastSyncError(null);

  try {
    const client = createExtensionApiClient();
    const token = await getValidAccessToken();
    if (!token) {
      await setLastSyncError("Session expired. Please sign in again.");
      return;
    }

    const nowMs = Date.now();
    let queue = await getSyncQueue();
    if (options?.force && queue.some((op) => op.permanentFailure || op.attempts > 0)) {
      queue = queue.map((op) => ({
        ...op,
        attempts: 0,
        nextRetryAt: 0,
        permanentFailure: false,
        lastError: null,
      }));
      await setSyncQueue(queue);
    }

    const dueOps = options?.force
      ? queue
      : queue.filter((op) => !op.permanentFailure && op.nextRetryAt <= nowMs);

    if (dueOps.length > 0) {
      const batch = dueOps.slice(0, 50);
      try {
        const pushResult = await client.pushSync({
          operations: batch.map((op) => ({
            operationId: op.operationId,
            operationType: op.operationType,
            payload: op.payload,
          })),
        });

        await applyPushResults(batch, pushResult.results);
        if (pushResult.cursor) {
          await setSyncCursor(pushResult.cursor);
        }
      } catch (err) {
        await handleBatchFailure(batch, err);
        return;
      }
    }

    // Pull incremental changes from server
    const currentCursor = await getSyncCursor();
    let cursor = currentCursor;
    let hasMore = true;
    let safetyPages = 0;

    while (hasMore && safetyPages < 10) {
      const pullResult = await client.pullSync(cursor);
      await mergePulledServerState(pullResult.notes, pullResult.blocks);
      cursor = pullResult.cursor;
      hasMore = pullResult.hasMore;
      safetyPages += 1;
    }

    if (cursor) {
      await setSyncCursor(cursor);
    }

    const remainingQueue = await getSyncQueue();
    if (remainingQueue.length === 0) {
      await setLastSyncedAt(new Date().toISOString());
      await setLastSyncError(null);
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : "Synchronization failed.";
    await setLastSyncError(message);
    await scheduleRetryAlarm(30_000);
  } finally {
    await setIsSynchronizing(false);
  }
}

async function applyPushResults(
  batch: QueuedSyncOperation[],
  results: Array<{
    operationId: string;
    status: "applied" | "duplicate" | "conflict" | "rejected";
    error?: string;
    serverNote?: Note;
    serverBlock?: NoteBlock;
    conflict?: SyncConflict;
  }>,
): Promise<void> {
  const resultMap = new Map(results.map((r) => [r.operationId, r]));
  let queue = await getSyncQueue();
  let notes = await getStoredNotes();
  const conflicts = await getConflicts();
  const extraOps: QueuedSyncOperation[] = [];

  for (const op of batch) {
    const res = resultMap.get(op.operationId);
    if (!res) continue;

    if (res.status === "applied" || res.status === "duplicate") {
      queue = queue.filter((q) => q.operationId !== op.operationId);

      if (res.serverNote) {
        notes = upsertLocalNoteMetadata(notes, res.serverNote);
      }
      if (res.serverBlock) {
        notes = upsertLocalBlock(notes, res.serverBlock);
      }
    } else if (res.status === "conflict") {
      queue = queue.filter((q) => q.operationId !== op.operationId);

      // Preserve conflicting local content non-destructively in a separate conflict copy
      if (res.conflict) {
        const targetNote = notes.find((n) => n.id === res.conflict!.noteId);
        if (targetNote) {
          const conflictCopy = createConflictPreservedCopy(
            targetNote,
            res.serverNote?.title ?? targetNote.title,
          );
          notes = [conflictCopy, ...notes];

          // Queue the conflict copy so the user's conflicting edits are preserved in the cloud too
          const now = new Date().toISOString();
          extraOps.push({
            operationId: generateUuid(),
            operationType: "UPSERT_NOTE",
            createdAt: now,
            attempts: 0,
            nextRetryAt: 0,
            payload: {
              note: {
                id: conflictCopy.id,
                title: conflictCopy.title,
                collectionId: conflictCopy.collectionId,
                isFavorite: conflictCopy.isFavorite,
                baseRevision: 0,
                createdAt: conflictCopy.createdAt,
                updatedAt: conflictCopy.updatedAt,
              },
            },
          });
          for (const block of conflictCopy.blocks ?? []) {
            extraOps.push({
              operationId: generateUuid(),
              operationType: "UPSERT_BLOCK",
              createdAt: now,
              attempts: 0,
              nextRetryAt: 0,
              payload: {
                block: {
                  id: block.id,
                  noteId: conflictCopy.id,
                  type: block.type,
                  content: block.content,
                  formatting: block.formatting,
                  originalText: block.originalText,
                  sourceUrl: block.sourceUrl,
                  sourceTitle: block.sourceTitle,
                  sourceDomain: block.sourceDomain,
                  anchorMetadata: block.anchorMetadata,
                  position: block.position,
                  baseRevision: 0,
                  createdAt: block.createdAt,
                  updatedAt: block.updatedAt,
                },
              },
            });
          }

          conflicts.push({
            ...res.conflict,
            preservedConflictNoteId: conflictCopy.id,
          });
        } else {
          conflicts.push(res.conflict);
        }
      }

      if (res.serverNote) {
        notes = upsertLocalNoteMetadata(notes, res.serverNote);
      }
      if (res.serverBlock) {
        notes = upsertLocalBlock(notes, res.serverBlock);
      }
    } else if (res.status === "rejected") {
      queue = queue.map((q) =>
        q.operationId === op.operationId
          ? {
              ...q,
              attempts: q.attempts + 1,
              permanentFailure: true,
              lastError: res.error ?? "Operation rejected by server.",
            }
          : q,
      );
      await setLastSyncError(res.error ?? "An operation was rejected by the server.");
    }
  }

  await setStoredNotes(notes);
  await setConflicts(conflicts);
  await setSyncQueue([...queue, ...extraOps]);
}

async function handleBatchFailure(
  batch: QueuedSyncOperation[],
  err: unknown,
): Promise<void> {
  const status = err instanceof MarginApiError ? err.status : 0;
  const message = err instanceof Error ? err.message : "Network error during sync.";
  const isPermanent = status > 0 && isPermanentHttpError(status);

  const batchIds = new Set(batch.map((b) => b.operationId));
  const queue = await getSyncQueue();
  let shortestNextDelay = 15 * 60_000;

  const updated = queue.map((op) => {
    if (!batchIds.has(op.operationId)) return op;
    const attempts = op.attempts + 1;
    const permanentFailure = isPermanent || attempts >= MAX_RETRY_ATTEMPTS;
    const delayMs = calculateBackoffMs(attempts);
    if (!permanentFailure && delayMs < shortestNextDelay) {
      shortestNextDelay = delayMs;
    }
    return {
      ...op,
      attempts,
      nextRetryAt: Date.now() + delayMs,
      lastError: message,
      permanentFailure,
    };
  });

  await setSyncQueue(updated);
  await setLastSyncError(message);

  if (!isPermanent) {
    await scheduleRetryAlarm(shortestNextDelay);
  }
}

function upsertLocalNoteMetadata(notes: Note[], serverNote: Note): Note[] {
  const idx = notes.findIndex((n) => n.id === serverNote.id);
  if (idx === -1) {
    return [serverNote, ...notes];
  }
  const existing = notes[idx]!;
  const merged: Note = {
    ...existing,
    ...serverNote,
    blocks: existing.blocks ?? serverNote.blocks ?? [],
  };
  const copy = [...notes];
  copy[idx] = merged;
  return copy;
}

function upsertLocalBlock(notes: Note[], serverBlock: NoteBlock): Note[] {
  return notes.map((note) => {
    if (note.id !== serverBlock.noteId) return note;
    const blocks = [...(note.blocks ?? [])];
    const bIdx = blocks.findIndex((b) => b.id === serverBlock.id);
    if (bIdx === -1) {
      blocks.push(serverBlock);
    } else {
      blocks[bIdx] = serverBlock;
    }
    blocks.sort((a, b) => a.position - b.position);
    return {
      ...note,
      blocks: blocks.filter((b) => !b.deletedAt),
      updatedAt:
        serverBlock.updatedAt > note.updatedAt
          ? serverBlock.updatedAt
          : note.updatedAt,
    };
  });
}

async function mergePulledServerState(
  serverNotes: Note[],
  serverBlocks: NoteBlock[],
): Promise<void> {
  const queue = await getSyncQueue();
  const pendingNoteIds = new Set<string>();
  const pendingBlockIds = new Set<string>();

  for (const op of queue) {
    if (op.payload.note?.id) pendingNoteIds.add(op.payload.note.id);
    if (op.payload.block?.id) pendingBlockIds.add(op.payload.block.id);
    if (op.payload.block?.noteId) pendingNoteIds.add(op.payload.block.noteId);
    if (op.payload.reorder?.noteId) pendingNoteIds.add(op.payload.reorder.noteId);
  }

  let localNotes = await getStoredNotes();
  const noteMap = new Map<string, Note>(localNotes.map((n) => [n.id, n]));

  for (const sNote of serverNotes) {
    const existing = noteMap.get(sNote.id);
    if (sNote.deletedAt) {
      // Tombstone: remove deleted note unless it has pending local changes
      if (!pendingNoteIds.has(sNote.id)) {
        noteMap.delete(sNote.id);
      }
      continue;
    }

    if (!existing) {
      noteMap.set(sNote.id, { ...sNote, blocks: sNote.blocks ?? [] });
    } else if (!pendingNoteIds.has(sNote.id)) {
      noteMap.set(sNote.id, {
        ...existing,
        ...sNote,
        blocks: existing.blocks ?? sNote.blocks ?? [],
      });
    }
  }

  for (const sBlock of serverBlocks) {
    if (pendingBlockIds.has(sBlock.id)) continue;
    const parent = noteMap.get(sBlock.noteId);
    if (!parent) continue;

    const blocks = [...(parent.blocks ?? [])];
    const bIdx = blocks.findIndex((b) => b.id === sBlock.id);

    if (sBlock.deletedAt) {
      // Deletion tombstone
      if (bIdx !== -1) {
        blocks.splice(bIdx, 1);
      }
    } else if (bIdx === -1) {
      blocks.push(sBlock);
    } else {
      blocks[bIdx] = sBlock;
    }

    blocks.sort((a, b) => a.position - b.position);
    noteMap.set(sBlock.noteId, {
      ...parent,
      blocks,
    });
  }

  localNotes = Array.from(noteMap.values()).sort((a, b) =>
    b.updatedAt.localeCompare(a.updatedAt),
  );
  await setStoredNotes(localNotes);

  // Handle active note deleted from dashboard
  const activeId = await getActiveNoteId();
  if (activeId && !localNotes.some((n) => n.id === activeId && !n.deletedAt)) {
    const nextActive = localNotes.find((n) => !n.deletedAt)?.id ?? null;
    await setActiveNoteId(nextActive);
  }
}
