import { describe, expect, it } from "vitest";
import type { Note, QueuedSyncOperation } from "@margin/types";
import {
  calculateBackoffMs,
  createConflictPreservedCopy,
  deduplicateQueuedOperations,
  isPermanentHttpError,
} from "@margin/utils";
import { computeSyncStatus } from "../../apps/extension/services/storage";
import { isValidExtensionRequest } from "../../apps/extension/utils/messages";

describe("Sync queue, backoff, and conflict preservation", () => {
  it("computes exponential backoff capped at maxMs", () => {
    const d0 = calculateBackoffMs(0, 5000, 60000);
    const d2 = calculateBackoffMs(2, 5000, 60000);
    const d10 = calculateBackoffMs(10, 5000, 60000);
    expect(d0).toBeGreaterThanOrEqual(5000);
    expect(d0).toBeLessThanOrEqual(6000);
    expect(d2).toBeGreaterThanOrEqual(20000);
    expect(d10).toBeLessThanOrEqual(60000);
  });

  it("classifies permanent vs transient HTTP errors accurately", () => {
    expect(isPermanentHttpError(400)).toBe(true);
    expect(isPermanentHttpError(403)).toBe(true);
    expect(isPermanentHttpError(404)).toBe(true);
    expect(isPermanentHttpError(422)).toBe(true);
    expect(isPermanentHttpError(401)).toBe(false);
    expect(isPermanentHttpError(429)).toBe(false);
    expect(isPermanentHttpError(500)).toBe(false);
    expect(isPermanentHttpError(503)).toBe(false);
  });

  it("deduplicates queued operations by operationId", () => {
    const op: QueuedSyncOperation = {
      operationId: "11111111-1111-4111-8111-111111111111",
      operationType: "UPSERT_NOTE",
      payload: { note: { id: "22222222-2222-4222-8222-222222222222", title: "Test" } },
      createdAt: new Date().toISOString(),
      attempts: 0,
      nextRetryAt: 0,
    };
    const deduped = deduplicateQueuedOperations([op, op]);
    expect(deduped).toHaveLength(1);
  });

  it("preserves conflicting local note content non-destructively", () => {
    const localNote: Note = {
      id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      userId: "user-1",
      collectionId: null,
      title: "Original Title",
      isFavorite: false,
      revision: 2,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:05:00.000Z",
      deletedAt: null,
      blocks: [
        {
          id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
          noteId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
          type: "highlight",
          content: "Important local edit",
          formatting: null,
          originalText: "Important local edit",
          sourceUrl: "https://example.com",
          sourceTitle: "Example",
          sourceDomain: "example.com",
          anchorMetadata: null,
          position: 0,
          revision: 1,
          createdAt: "2026-01-01T00:01:00.000Z",
          updatedAt: "2026-01-01T00:01:00.000Z",
          deletedAt: null,
        },
      ],
    };

    const copy = createConflictPreservedCopy(localNote, "Server Updated Title");
    expect(copy.id).not.toBe(localNote.id);
    expect(copy.title).toContain("Server Updated Title");
    expect(copy.title).toContain("conflict");
    expect(copy.hasConflict).toBe(true);
    expect(copy.blocks).toHaveLength(1);
    expect(copy.blocks![0]!.noteId).toBe(copy.id);
    expect(copy.blocks![0]!.id).not.toBe(localNote.blocks![0]!.id);
    expect(copy.blocks![0]!.content).toBe("Important local edit");
  });

  it("never reports synced before backend confirmation or while offline", () => {
    expect(
      computeSyncStatus({
        isAuthenticated: false,
        isOnline: true,
        isSynchronizing: false,
        queue: [],
        lastSyncedAt: null,
        lastSyncError: null,
      }),
    ).toBe("sign_in_required");

    expect(
      computeSyncStatus({
        isAuthenticated: true,
        isOnline: false,
        isSynchronizing: false,
        queue: [],
        lastSyncedAt: "2026-01-01T00:00:00.000Z",
        lastSyncError: null,
      }),
    ).toBe("offline");

    expect(
      computeSyncStatus({
        isAuthenticated: true,
        isOnline: true,
        isSynchronizing: false,
        queue: [
          {
            operationId: "op-1",
            operationType: "UPSERT_NOTE",
            payload: {},
            createdAt: "2026-01-01T00:00:00.000Z",
            attempts: 0,
            nextRetryAt: 0,
          },
        ],
        lastSyncedAt: "2026-01-01T00:00:00.000Z",
        lastSyncError: null,
      }),
    ).toBe("saved_locally");

    expect(
      computeSyncStatus({
        isAuthenticated: true,
        isOnline: true,
        isSynchronizing: false,
        queue: [],
        lastSyncedAt: "2026-01-01T00:00:00.000Z",
        lastSyncError: null,
      }),
    ).toBe("synced");
  });

  it("validates extension runtime messages and rejects foreign senders", () => {
    expect(
      isValidExtensionRequest(
        { type: "MARGIN_GET_STATE" },
        "my-ext-id",
        "my-ext-id",
      ),
    ).toBe(true);
    expect(
      isValidExtensionRequest(
        { type: "MARGIN_GET_STATE" },
        "foreign-ext-id",
        "my-ext-id",
      ),
    ).toBe(false);
    expect(
      isValidExtensionRequest(
        { type: "UNKNOWN_TYPE" },
        "my-ext-id",
        "my-ext-id",
      ),
    ).toBe(false);
  });
});
