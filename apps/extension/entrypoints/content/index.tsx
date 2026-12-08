import React, { useCallback, useEffect, useRef, useState } from "react";
import ReactDOM from "react-dom/client";
import type { ExtensionStateSnapshot, FloatingWindowGeometry } from "@margin/types";
import { extractDomain, sanitizeHttpUrl } from "@margin/utils";
import { FloatingWindow } from "../../components/FloatingWindow";
import { DEFAULT_PREFERENCES } from "../../services/storage";
import type { ExtensionRequestMessage, ExtensionResponse } from "../../utils/messages";
import {
  extractWebpageSelection,
  MARGIN_SHADOW_HOST_ID,
  shouldInterceptCaptureKey,
  type ExtractedSelection,
} from "../../utils/selection";
import "../../assets/shadow.css";

const EMPTY_STATE: ExtensionStateSnapshot = {
  notes: [],
  activeNoteId: null,
  syncStatus: "sign_in_required",
  pendingCount: 0,
  lastSyncedAt: null,
  lastSyncError: null,
  preferences: DEFAULT_PREFERENCES,
  auth: {
    isAuthenticated: false,
    userId: null,
    email: null,
    displayName: null,
    hasGuestNotes: false,
    guestNoteCount: 0,
  },
  conflicts: [],
};

async function sendBgMessage<T = unknown>(
  message: ExtensionRequestMessage,
): Promise<ExtensionResponse<T>> {
  try {
    if (!chrome.runtime?.id) {
      return {
        ok: false,
        error: "Extension was updated or reloaded. Refresh this tab to reconnect.",
      };
    }
    return (await chrome.runtime.sendMessage(message)) as ExtensionResponse<T>;
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? err.message
          : "Extension was reloaded. Refresh this tab to continue syncing.",
    };
  }
}

interface ContentRootProps {
  shadowHost: HTMLElement;
}

const ContentRoot: React.FC<ContentRootProps> = ({ shadowHost }) => {
  const [open, setOpen] = useState(true);
  const [state, setState] = useState<ExtensionStateSnapshot>(EMPTY_STATE);
  const [selection, setSelection] = useState<ExtractedSelection | null>(null);
  const [captureFlash, setCaptureFlash] = useState<string | null>(null);

  const selectionRef = useRef<ExtractedSelection | null>(null);
  const stateRef = useRef<ExtensionStateSnapshot>(state);
  const openRef = useRef(open);
  const savingLockRef = useRef(false);
  const flashTimerRef = useRef<number | null>(null);

  selectionRef.current = selection;
  stateRef.current = state;
  openRef.current = open;

  const showFlash = useCallback((msg: string) => {
    setCaptureFlash(msg);
    if (flashTimerRef.current) {
      window.clearTimeout(flashTimerRef.current);
    }
    flashTimerRef.current = window.setTimeout(() => {
      setCaptureFlash(null);
    }, 2000);
  }, []);

  // Load initial state and subscribe to background state updates
  useEffect(() => {
    let mounted = true;
    void sendBgMessage<ExtensionStateSnapshot>({ type: "MARGIN_GET_STATE" }).then(
      (res) => {
        if (mounted && res.ok && res.data) {
          setState(res.data);
        }
      },
    );

    const onRuntimeMessage = (
      msg: { type?: string; payload?: unknown },
      _sender: chrome.runtime.MessageSender,
      sendResponse: (resp?: unknown) => void,
    ) => {
      if (msg?.type === "MARGIN_PING") {
        sendResponse({ pong: true });
        return false;
      }
      if (msg?.type === "MARGIN_STATE_UPDATED" && msg.payload) {
        setState(msg.payload as ExtensionStateSnapshot);
        return false;
      }
      if (msg?.type === "MARGIN_CONTENT_TOGGLE") {
        const payload = msg.payload as { open?: boolean } | undefined;
        setOpen((prev) => (payload?.open !== undefined ? payload.open : !prev));
        return false;
      }
      if (msg?.type === "MARGIN_CONTENT_MINIMIZE") {
        setState((prev) => ({
          ...prev,
          preferences: {
            ...prev.preferences,
            floatingWindow: {
              ...prev.preferences.floatingWindow,
              minimized: !prev.preferences.floatingWindow.minimized,
            },
          },
        }));
        return false;
      }
      return false;
    };

    chrome.runtime.onMessage.addListener(onRuntimeMessage);

    const onOnline = () => {
      void sendBgMessage<ExtensionStateSnapshot>({
        type: "MARGIN_TRIGGER_SYNC",
      }).then((res) => {
        if (mounted && res.ok && res.data) {
          setState(res.data);
        }
      });
    };
    window.addEventListener("online", onOnline);

    return () => {
      mounted = false;
      window.removeEventListener("online", onOnline);
      chrome.runtime.onMessage.removeListener(onRuntimeMessage);
    };
  }, []);

  // Live webpage text selection listener (fast, debounced lightly via rAF for rapid selection)
  useEffect(() => {
    let rafId: number | null = null;

    const refreshSelection = () => {
      if (!openRef.current) return;
      const extracted = extractWebpageSelection(shadowHost);
      setSelection(extracted);
    };

    const scheduleRefresh = () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        rafId = null;
        refreshSelection();
      });
    };

    const onSelectionChange = () => scheduleRefresh();
    const onMouseUp = () => scheduleRefresh();
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.shiftKey || e.key.startsWith("Arrow")) {
        scheduleRefresh();
      }
    };

    document.addEventListener("selectionchange", onSelectionChange);
    document.addEventListener("mouseup", onMouseUp, true);
    document.addEventListener("keyup", onKeyUp, true);

    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      document.removeEventListener("selectionchange", onSelectionChange);
      document.removeEventListener("mouseup", onMouseUp, true);
      document.removeEventListener("keyup", onKeyUp, true);
    };
  }, [shadowHost]);

  const handleSaveSelection = useCallback(async () => {
    const currentSel = selectionRef.current;
    if (!currentSel || savingLockRef.current) return;
    savingLockRef.current = true;

    try {
      const currentUrl = sanitizeHttpUrl(window.location.href);
      const res = await sendBgMessage<{ state: ExtensionStateSnapshot }>({
        type: "MARGIN_CAPTURE_BLOCK",
        payload: {
          noteId: stateRef.current.activeNoteId ?? undefined,
          fallbackTitle:
            document.title || extractDomain(currentUrl) || "Reading Notes",
          type: "highlight",
          content: currentSel.text,
          sourceUrl: currentUrl,
          sourceTitle: document.title || null,
          sourceDomain: extractDomain(currentUrl),
          anchorMetadata: currentSel.anchorMetadata,
        },
      });

      if (res.ok && res.data?.state) {
        setState(res.data.state);
        setSelection(null);
        if (stateRef.current.preferences.autoClearPageSelection) {
          window.getSelection()?.removeAllRanges();
        }
        showFlash("Saved to note");
      } else if (!res.ok && res.error) {
        showFlash(res.error);
      }
    } finally {
      savingLockRef.current = false;
    }
  }, [showFlash]);

  const handleClearSelection = useCallback(() => {
    setSelection(null);
    window.getSelection()?.removeAllRanges();
  }, []);

  // Enter-to-save and Escape-to-cancel capture key handling
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && openRef.current && selectionRef.current) {
        setSelection(null);
        return;
      }

      const currentState = stateRef.current;
      const shouldCapture = shouldInterceptCaptureKey(e, {
        panelOpen: openRef.current,
        panelMinimized: currentState.preferences.floatingWindow.minimized,
        hasValidSelection: Boolean(selectionRef.current),
        enterToSaveEnabled: currentState.preferences.enterToSaveEnabled,
        alternativeCaptureShortcut:
          currentState.preferences.alternativeCaptureShortcut,
        shadowHost,
      });

      if (!shouldCapture) return;

      e.preventDefault();
      e.stopPropagation();
      void handleSaveSelection();
    };

    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [handleSaveSelection, shadowHost]);

  // Clear preview if panel closes
  const handleClose = useCallback(() => {
    setOpen(false);
    setSelection(null);
    void sendBgMessage({ type: "MARGIN_TOGGLE_PANEL", payload: { open: false } });
  }, []);

  const handleAddThought = useCallback(
    async (content: string) => {
      const currentUrl = sanitizeHttpUrl(window.location.href);
      const res = await sendBgMessage<{ state: ExtensionStateSnapshot }>({
        type: "MARGIN_CAPTURE_BLOCK",
        payload: {
          noteId: stateRef.current.activeNoteId ?? undefined,
          fallbackTitle:
            document.title || extractDomain(currentUrl) || "Reading Notes",
          type: "thought",
          content,
        },
      });
      if (res.ok && res.data?.state) {
        setState(res.data.state);
        showFlash("Thought added");
      }
    },
    [showFlash],
  );

  const handleCreateNote = useCallback(async (title: string) => {
    const res = await sendBgMessage<{ state: ExtensionStateSnapshot }>({
      type: "MARGIN_CREATE_NOTE",
      payload: { title, setActive: true },
    });
    if (res.ok && res.data?.state) {
      setState(res.data.state);
    }
  }, []);

  const handleRenameNote = useCallback(async (noteId: string, title: string) => {
    await sendBgMessage({
      type: "MARGIN_RENAME_NOTE",
      payload: { noteId, title },
    });
  }, []);

  const handleSelectNote = useCallback(async (noteId: string) => {
    await sendBgMessage({
      type: "MARGIN_SET_ACTIVE_NOTE",
      payload: { noteId },
    });
  }, []);

  const handleUpdateBlock = useCallback(
    async (noteId: string, blockId: string, content: string) => {
      await sendBgMessage({
        type: "MARGIN_UPDATE_BLOCK",
        payload: { noteId, blockId, content },
      });
    },
    [],
  );

  const handleDeleteBlock = useCallback(
    async (noteId: string, blockId: string) => {
      await sendBgMessage({
        type: "MARGIN_DELETE_BLOCK",
        payload: { noteId, blockId },
      });
    },
    [],
  );

  const handleUpdateGeometry = useCallback((geom: FloatingWindowGeometry) => {
    void sendBgMessage({
      type: "MARGIN_UPDATE_WINDOW_GEOMETRY",
      payload: geom,
    });
  }, []);

  const handleRetrySync = useCallback(async () => {
    const res = await sendBgMessage<ExtensionStateSnapshot>({
      type: "MARGIN_TRIGGER_SYNC",
    });
    if (res.ok && res.data) {
      setState(res.data);
    }
  }, []);

  const handleDismissConflict = useCallback(async (entityId: string) => {
    await sendBgMessage({
      type: "MARGIN_RESOLVE_CONFLICT",
      payload: { entityId },
    });
  }, []);

  return (
    <FloatingWindow
      open={open}
      state={state}
      selection={selection}
      captureFlash={captureFlash}
      onClose={handleClose}
      onClearSelection={handleClearSelection}
      onSaveSelection={handleSaveSelection}
      onAddThought={handleAddThought}
      onCreateNote={handleCreateNote}
      onRenameNote={handleRenameNote}
      onSelectNote={handleSelectNote}
      onUpdateBlock={handleUpdateBlock}
      onDeleteBlock={handleDeleteBlock}
      onUpdateGeometry={handleUpdateGeometry}
      onRetrySync={handleRetrySync}
      onDismissConflict={handleDismissConflict}
    />
  );
};

export default defineContentScript({
  registration: "runtime",
  matches: ["http://*/*", "https://*/*"],
  cssInjectionMode: "ui",

  async main(ctx) {
    // Prevent duplicate injection on the same page
    if (document.getElementById(MARGIN_SHADOW_HOST_ID)) {
      return;
    }

    const ui = await createShadowRootUi(ctx, {
      name: MARGIN_SHADOW_HOST_ID,
      position: "inline",
      anchor: "body",
      append: "last",
      onMount: (container, _shadow, shadowHost) => {
        shadowHost.id = MARGIN_SHADOW_HOST_ID;
        const root = ReactDOM.createRoot(container);
        root.render(
          <React.StrictMode>
            <ContentRoot shadowHost={shadowHost} />
          </React.StrictMode>,
        );
        return root;
      },
      onRemove: (root) => {
        root?.unmount();
      },
    });

    ui.mount();
  },
});
