import type { ExtensionPreferences, Note, NoteBlock } from "@margin/types";
import { extractDomain, generateUuid, sanitizeHttpUrl } from "@margin/utils";
import {
  migrateGuestNotes,
  signInWithEmail,
  signInWithWebPkce,
  signOutExtension,
  signUpWithEmail,
} from "../services/auth";
import {
  buildStateSnapshot,
  getActiveNoteId,
  getAuthSession,
  getConflicts,
  getPanelOpen,
  getPreferences,
  getStoredNotes,
  setActiveNoteId,
  setConflicts,
  setIsSynchronizing,
  setPanelOpen,
  setPreferences,
  setStoredNotes,
} from "../services/storage";
import {
  enqueueSyncOperation,
  ensurePeriodicSyncAlarm,
  runSyncCycle,
  SYNC_ALARM_NAME,
} from "../services/sync";
import {
  isValidExtensionRequest,
  type ExtensionRequestMessage,
  type ExtensionResponse,
} from "../utils/messages";
import { isUnsupportedPageUrl } from "../utils/selection";

async function broadcastStateUpdate(): Promise<void> {
  const snapshot = await buildStateSnapshot();
  // Notify extension views (popup/options)
  chrome.runtime
    .sendMessage({ type: "MARGIN_STATE_UPDATED", payload: snapshot })
    .catch(() => undefined);

  // Notify tabs that currently have the content script mounted
  try {
    const tabs = await chrome.tabs.query({});
    for (const tab of tabs) {
      if (tab.id !== undefined) {
        chrome.tabs
          .sendMessage(tab.id, {
            type: "MARGIN_STATE_UPDATED",
            payload: snapshot,
          })
          .catch(() => undefined);
      }
    }
  } catch {
    // Ignore tab query errors
  }
}

async function ensureContentScriptInjected(tabId: number): Promise<boolean> {
  try {
    const response = await chrome.tabs.sendMessage(tabId, {
      type: "MARGIN_PING",
    });
    if (response?.pong) return true;
  } catch {
    // Not injected yet
  }

  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ["content-scripts/content.js"],
    });
    return true;
  } catch {
    return false;
  }
}

async function togglePanelOnTab(tabId?: number, explicitOpen?: boolean): Promise<{
  ok: boolean;
  error?: string;
}> {
  let targetTab: chrome.tabs.Tab | undefined;
  if (tabId !== undefined) {
    targetTab = await chrome.tabs.get(tabId).catch(() => undefined);
  } else {
    const [active] = await chrome.tabs.query({
      active: true,
      lastFocusedWindow: true,
    });
    targetTab = active;
  }

  if (!targetTab || targetTab.id === undefined) {
    return { ok: false, error: "No active browser tab found." };
  }

  const pageCheck = isUnsupportedPageUrl(targetTab.url);
  if (pageCheck.unsupported) {
    return {
      ok: false,
      error: pageCheck.reason ?? "This page is not supported by Sniply.",
    };
  }

  const injected = await ensureContentScriptInjected(targetTab.id);
  if (!injected) {
    return {
      ok: false,
      error:
        "Unable to attach Sniply to this page. Check extension permissions or reload the tab.",
    };
  }

  const nextOpen = explicitOpen ?? !(await getPanelOpen());
  await setPanelOpen(nextOpen);

  await chrome.tabs
    .sendMessage(targetTab.id, {
      type: "MARGIN_CONTENT_TOGGLE",
      payload: { open: nextOpen },
    })
    .catch(() => undefined);

  return { ok: true };
}

async function createNoteLocal(
  title: string,
  setActive = true,
): Promise<Note> {
  const session = await getAuthSession();
  const now = new Date().toISOString();
  const trimmedTitle = title.trim().slice(0, 240) || "Untitled Note";

  const newNote: Note = {
    id: generateUuid(),
    userId: session?.userId ?? "guest",
    collectionId: null,
    title: trimmedTitle,
    isFavorite: false,
    revision: 1,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    blocks: [],
    isGuest: !session,
  };

  const notes = await getStoredNotes();
  await setStoredNotes([newNote, ...notes]);
  if (setActive) {
    await setActiveNoteId(newNote.id);
  }

  await enqueueSyncOperation("UPSERT_NOTE", {
    note: {
      id: newNote.id,
      title: newNote.title,
      collectionId: null,
      isFavorite: false,
      baseRevision: 0,
      createdAt: now,
      updatedAt: now,
    },
  });

  void runSyncCycle();
  return newNote;
}

async function handleRequest(
  message: ExtensionRequestMessage,
): Promise<ExtensionResponse> {
  switch (message.type) {
    case "MARGIN_GET_STATE": {
      const state = await buildStateSnapshot();
      return { ok: true, data: state };
    }

    case "MARGIN_CREATE_NOTE": {
      const note = await createNoteLocal(
        message.payload.title,
        message.payload.setActive ?? true,
      );
      await broadcastStateUpdate();
      const state = await buildStateSnapshot();
      return { ok: true, data: { note, state } };
    }

    case "MARGIN_RENAME_NOTE": {
      const notes = await getStoredNotes();
      const target = notes.find((n) => n.id === message.payload.noteId);
      if (!target) {
        return { ok: false, error: "Note not found." };
      }
      const now = new Date().toISOString();
      const trimmedTitle = message.payload.title.trim().slice(0, 240);
      if (!trimmedTitle) {
        return { ok: false, error: "Note title cannot be empty." };
      }
      const updatedNote: Note = {
        ...target,
        title: trimmedTitle,
        updatedAt: now,
      };
      await setStoredNotes(
        notes.map((n) => (n.id === updatedNote.id ? updatedNote : n)),
      );
      await enqueueSyncOperation("UPSERT_NOTE", {
        note: {
          id: updatedNote.id,
          title: updatedNote.title,
          collectionId: updatedNote.collectionId,
          isFavorite: updatedNote.isFavorite,
          baseRevision: updatedNote.revision,
          createdAt: updatedNote.createdAt,
          updatedAt: now,
        },
      });
      await broadcastStateUpdate();
      void runSyncCycle();
      return { ok: true, data: { note: updatedNote } };
    }

    case "MARGIN_SET_ACTIVE_NOTE": {
      const notes = await getStoredNotes();
      const exists = notes.some(
        (n) => n.id === message.payload.noteId && !n.deletedAt,
      );
      if (!exists) {
        return { ok: false, error: "Selected note does not exist." };
      }
      await setActiveNoteId(message.payload.noteId);
      await broadcastStateUpdate();
      return { ok: true };
    }

    case "MARGIN_CAPTURE_BLOCK": {
      const content = message.payload.content;
      if (!content || content.trim().length === 0) {
        return { ok: false, error: "Cannot save empty content." };
      }

      const notes = await getStoredNotes();
      const activeId = message.payload.noteId ?? (await getActiveNoteId());
      let targetNote = activeId
        ? notes.find((n) => n.id === activeId && !n.deletedAt)
        : notes.find((n) => !n.deletedAt);

      if (!targetNote) {
        targetNote = await createNoteLocal(
          message.payload.fallbackTitle ||
            message.payload.sourceTitle ||
            "Reading Notes",
          true,
        );
      }

      const currentNotes = await getStoredNotes();
      const freshTarget =
        currentNotes.find((n) => n.id === targetNote!.id) ?? targetNote;
      const existingBlocks = freshTarget.blocks ?? [];
      const nextPosition =
        existingBlocks.length > 0
          ? Math.max(...existingBlocks.map((b) => b.position)) + 1
          : 0;

      const now = new Date().toISOString();
      const safeUrl = sanitizeHttpUrl(message.payload.sourceUrl);
      const safeDomain =
        message.payload.sourceDomain ?? extractDomain(safeUrl);

      const newBlock: NoteBlock = {
        id: generateUuid(),
        noteId: freshTarget.id,
        type: message.payload.type,
        content: content.trimEnd(),
        formatting: null,
        originalText:
          message.payload.type === "highlight" ? content.trimEnd() : null,
        sourceUrl: message.payload.type === "highlight" ? safeUrl : null,
        sourceTitle:
          message.payload.type === "highlight"
            ? (message.payload.sourceTitle?.trim().slice(0, 500) ?? null)
            : null,
        sourceDomain:
          message.payload.type === "highlight" ? safeDomain : null,
        anchorMetadata: message.payload.anchorMetadata ?? null,
        position: nextPosition,
        revision: 1,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      };

      const updatedNote: Note = {
        ...freshTarget,
        updatedAt: now,
        blocks: [...existingBlocks, newBlock],
      };

      await setStoredNotes(
        currentNotes.map((n) => (n.id === updatedNote.id ? updatedNote : n)),
      );
      await setActiveNoteId(updatedNote.id);

      await enqueueSyncOperation("UPSERT_BLOCK", {
        block: {
          id: newBlock.id,
          noteId: newBlock.noteId,
          type: newBlock.type,
          content: newBlock.content,
          formatting: newBlock.formatting,
          originalText: newBlock.originalText,
          sourceUrl: newBlock.sourceUrl,
          sourceTitle: newBlock.sourceTitle,
          sourceDomain: newBlock.sourceDomain,
          anchorMetadata: newBlock.anchorMetadata,
          position: newBlock.position,
          baseRevision: 0,
          createdAt: now,
          updatedAt: now,
        },
      });

      await broadcastStateUpdate();
      void runSyncCycle();

      const state = await buildStateSnapshot();
      return { ok: true, data: { note: updatedNote, block: newBlock, state } };
    }

    case "MARGIN_UPDATE_BLOCK": {
      const notes = await getStoredNotes();
      const targetNote = notes.find((n) => n.id === message.payload.noteId);
      if (!targetNote) {
        return { ok: false, error: "Note not found." };
      }
      const trimmed = message.payload.content.trim();
      if (!trimmed) {
        return { ok: false, error: "Block content cannot be empty." };
      }

      const now = new Date().toISOString();
      let updatedBlock: NoteBlock | null = null;
      const updatedBlocks = (targetNote.blocks ?? []).map((b) => {
        if (b.id !== message.payload.blockId) return b;
        updatedBlock = {
          ...b,
          content: message.payload.content.trimEnd(),
          updatedAt: now,
        };
        return updatedBlock;
      });

      if (!updatedBlock) {
        return { ok: false, error: "Block not found." };
      }

      const blockForSync: NoteBlock = updatedBlock;
      await setStoredNotes(
        notes.map((n) =>
          n.id === targetNote.id
            ? { ...n, blocks: updatedBlocks, updatedAt: now }
            : n,
        ),
      );

      await enqueueSyncOperation("UPSERT_BLOCK", {
        block: {
          id: blockForSync.id,
          noteId: blockForSync.noteId,
          type: blockForSync.type,
          content: blockForSync.content,
          formatting: blockForSync.formatting,
          originalText: blockForSync.originalText,
          sourceUrl: blockForSync.sourceUrl,
          sourceTitle: blockForSync.sourceTitle,
          sourceDomain: blockForSync.sourceDomain,
          anchorMetadata: blockForSync.anchorMetadata,
          position: blockForSync.position,
          baseRevision: blockForSync.revision,
          createdAt: blockForSync.createdAt,
          updatedAt: now,
        },
      });

      await broadcastStateUpdate();
      void runSyncCycle();
      return { ok: true, data: { block: blockForSync } };
    }

    case "MARGIN_DELETE_BLOCK": {
      const notes = await getStoredNotes();
      const targetNote = notes.find((n) => n.id === message.payload.noteId);
      if (!targetNote) {
        return { ok: false, error: "Note not found." };
      }

      const targetBlock = (targetNote.blocks ?? []).find(
        (b) => b.id === message.payload.blockId,
      );
      if (!targetBlock) {
        return { ok: false, error: "Block not found." };
      }

      const now = new Date().toISOString();
      const remaining = (targetNote.blocks ?? []).filter(
        (b) => b.id !== message.payload.blockId,
      );

      await setStoredNotes(
        notes.map((n) =>
          n.id === targetNote.id
            ? { ...n, blocks: remaining, updatedAt: now }
            : n,
        ),
      );

      await enqueueSyncOperation("DELETE_BLOCK", {
        block: {
          id: targetBlock.id,
          noteId: targetBlock.noteId,
          type: targetBlock.type,
          content: targetBlock.content,
          position: targetBlock.position,
          baseRevision: targetBlock.revision,
          deletedAt: now,
        },
      });

      await broadcastStateUpdate();
      void runSyncCycle();
      return { ok: true };
    }

    case "MARGIN_UPDATE_PREFS": {
      const current = await getPreferences();
      const next: ExtensionPreferences = {
        ...current,
        ...message.payload,
        floatingWindow: {
          ...current.floatingWindow,
          ...(message.payload.floatingWindow ?? {}),
        },
      };
      await setPreferences(next);
      await broadcastStateUpdate();
      return { ok: true, data: next };
    }

    case "MARGIN_UPDATE_WINDOW_GEOMETRY": {
      const current = await getPreferences();
      const next: ExtensionPreferences = {
        ...current,
        floatingWindow: {
          ...current.floatingWindow,
          ...message.payload,
        },
      };
      await setPreferences(next);
      return { ok: true, data: next.floatingWindow };
    }

    case "MARGIN_TOGGLE_PANEL": {
      const res = await togglePanelOnTab(
        message.payload?.tabId,
        message.payload?.open,
      );
      return res.ok ? { ok: true } : { ok: false, error: res.error };
    }

    case "MARGIN_MINIMIZE_PANEL": {
      const current = await getPreferences();
      const next: ExtensionPreferences = {
        ...current,
        floatingWindow: {
          ...current.floatingWindow,
          minimized: !current.floatingWindow.minimized,
        },
      };
      await setPreferences(next);
      await broadcastStateUpdate();
      return { ok: true };
    }

    case "MARGIN_TRIGGER_SYNC": {
      await runSyncCycle({ force: true });
      await broadcastStateUpdate();
      const state = await buildStateSnapshot();
      return { ok: true, data: state };
    }

    case "MARGIN_RESOLVE_CONFLICT": {
      const conflicts = await getConflicts();
      await setConflicts(
        conflicts.filter((c) => c.entityId !== message.payload.entityId),
      );
      await broadcastStateUpdate();
      return { ok: true };
    }

    case "MARGIN_SIGN_IN_EMAIL": {
      await signInWithEmail(message.payload.email, message.payload.password);
      await runSyncCycle({ force: true });
      await broadcastStateUpdate();
      const state = await buildStateSnapshot();
      return { ok: true, data: state };
    }

    case "MARGIN_SIGN_UP_EMAIL": {
      const result = await signUpWithEmail(
        message.payload.email,
        message.payload.password,
        message.payload.displayName,
      );
      if (result.session) {
        await runSyncCycle({ force: true });
      }
      await broadcastStateUpdate();
      const state = await buildStateSnapshot();
      return {
        ok: true,
        data: {
          requiresEmailVerification: result.requiresEmailVerification,
          state,
        },
      };
    }

    case "MARGIN_SIGN_IN_PKCE": {
      await signInWithWebPkce();
      await runSyncCycle({ force: true });
      await broadcastStateUpdate();
      const state = await buildStateSnapshot();
      return { ok: true, data: state };
    }

    case "MARGIN_SIGN_OUT": {
      const res = await signOutExtension(Boolean(message.payload?.force));
      if (res.requiresConfirmation) {
        return {
          ok: false,
          code: "UNSYNCED_CHANGES",
          error: `You have ${res.pendingCount} unsynchronized change(s). Confirm sign out to discard them or sync first.`,
          data: res,
        };
      }
      await broadcastStateUpdate();
      const state = await buildStateSnapshot();
      return { ok: true, data: state };
    }

    case "MARGIN_MIGRATE_GUEST_NOTES": {
      await migrateGuestNotes(message.payload.action);
      if (message.payload.action === "import") {
        await runSyncCycle({ force: true });
      }
      await broadcastStateUpdate();
      const state = await buildStateSnapshot();
      return { ok: true, data: state };
    }
  }
}

export default defineBackground(() => {
  void setIsSynchronizing(false);
  void ensurePeriodicSyncAlarm();

  chrome.runtime.onInstalled.addListener(() => {
    void ensurePeriodicSyncAlarm();
  });

  chrome.runtime.onStartup.addListener(() => {
    void ensurePeriodicSyncAlarm();
    void runSyncCycle();
  });

  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === SYNC_ALARM_NAME) {
      void runSyncCycle();
    }
  });

  chrome.commands.onCommand.addListener((command) => {
    if (command === "toggle-floating-window") {
      void togglePanelOnTab();
    } else if (command === "minimize-floating-window") {
      void (async () => {
        const current = await getPreferences();
        await setPreferences({
          ...current,
          floatingWindow: {
            ...current.floatingWindow,
            minimized: !current.floatingWindow.minimized,
          },
        });
        await broadcastStateUpdate();
      })();
    }
  });

  // Re-attach floating window after reload if user keeps it open & origin permission exists
  chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    if (changeInfo.status !== "complete" || !tab.url) return;
    const check = isUnsupportedPageUrl(tab.url);
    if (check.unsupported) return;

    void (async () => {
      const panelOpen = await getPanelOpen();
      if (!panelOpen) return;
      try {
        const originPattern = `${new URL(tab.url!).origin}/*`;
        const hasPerm = await chrome.permissions.contains({
          origins: [originPattern],
        });
        if (!hasPerm) return;
        const injected = await ensureContentScriptInjected(tabId);
        if (injected) {
          await chrome.tabs
            .sendMessage(tabId, {
              type: "MARGIN_CONTENT_TOGGLE",
              payload: { open: true },
            })
            .catch(() => undefined);
        }
      } catch {
        // Ignore invalid URLs or closed tabs
      }
    })();
  });

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!isValidExtensionRequest(message, sender.id, chrome.runtime.id)) {
      return false;
    }

    void handleRequest(message)
      .then((res) => sendResponse(res))
      .catch((err) => {
        sendResponse({
          ok: false,
          error: err instanceof Error ? err.message : "Unexpected error",
        } satisfies ExtensionResponse);
      });

    return true; // keep channel open for async response
  });
});
