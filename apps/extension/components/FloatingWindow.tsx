import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  ChevronDown,
  CornerDownLeft,
  ExternalLink,
  Maximize2,
  MessageSquarePlus,
  Minimize2,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import type {
  ExtensionStateSnapshot,
  FloatingWindowGeometry,
  NoteBlock,
} from "@margin/types";
import {
  clampFloatingWindowGeometry,
  extractDomain,
  formatRelativeTime,
  getDefaultFloatingWindowGeometry,
  sanitizeHttpUrl,
} from "@margin/utils";
import { getApiBaseUrl } from "../services/auth";
import type { ExtractedSelection } from "../utils/selection";
import { SyncStatusBadge } from "./SyncStatusBadge";

interface FloatingWindowProps {
  open: boolean;
  state: ExtensionStateSnapshot;
  selection: ExtractedSelection | null;
  captureFlash: string | null;
  onClose: () => void;
  onClearSelection: () => void;
  onSaveSelection: () => Promise<void>;
  onAddThought: (content: string) => Promise<void>;
  onCreateNote: (title: string) => Promise<void>;
  onRenameNote: (noteId: string, title: string) => Promise<void>;
  onSelectNote: (noteId: string) => Promise<void>;
  onUpdateBlock: (noteId: string, blockId: string, content: string) => Promise<void>;
  onDeleteBlock: (noteId: string, blockId: string) => Promise<void>;
  onUpdateGeometry: (geom: FloatingWindowGeometry) => void;
  onRetrySync: () => Promise<void>;
  onDismissConflict: (entityId: string) => Promise<void>;
}

export const FloatingWindow: React.FC<FloatingWindowProps> = ({
  open,
  state,
  selection,
  captureFlash,
  onClose,
  onClearSelection,
  onSaveSelection,
  onAddThought,
  onCreateNote,
  onRenameNote,
  onSelectNote,
  onUpdateBlock,
  onDeleteBlock,
  onUpdateGeometry,
  onRetrySync,
  onDismissConflict,
}) => {
  const [geometry, setGeometry] = useState<FloatingWindowGeometry>(() => {
    const viewport = {
      width: typeof window !== "undefined" ? window.innerWidth : 1280,
      height: typeof window !== "undefined" ? window.innerHeight : 800,
    };
    const stored = state.preferences.floatingWindow;
    if (!stored || stored.x > viewport.width - 100) {
      return getDefaultFloatingWindowGeometry(viewport);
    }
    return clampFloatingWindowGeometry(stored, viewport);
  });

  const [noteMenuOpen, setNoteMenuOpen] = useState(false);
  const [creatingNote, setCreatingNote] = useState(false);
  const [newNoteTitle, setNewNoteTitle] = useState("");
  const [renamingNote, setRenamingNote] = useState(false);
  const [renameTitle, setRenameTitle] = useState("");
  const [thoughtOpen, setThoughtOpen] = useState(false);
  const [thoughtText, setThoughtText] = useState("");
  const [editingBlockId, setEditingBlockId] = useState<string | null>(null);
  const [editingBlockContent, setEditingBlockContent] = useState("");
  const [savingAction, setSavingAction] = useState(false);

  const notesContainerRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{
    mode: "drag" | "resize";
    startX: number;
    startY: number;
    orig: FloatingWindowGeometry;
  } | null>(null);

  const isDark = useMemo(() => {
    if (state.preferences.theme === "dark") return true;
    if (state.preferences.theme === "light") return false;
    return (
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-color-scheme: dark)").matches
    );
  }, [state.preferences.theme]);

  const activeNote = useMemo(
    () => state.notes.find((n) => n.id === state.activeNoteId) ?? null,
    [state.notes, state.activeNoteId],
  );

  const blocks = useMemo(
    () =>
      [...(activeNote?.blocks ?? [])]
        .filter((b) => !b.deletedAt)
        .sort((a, b) => a.position - b.position),
    [activeNote],
  );

  useEffect(() => {
    setGeometry((prev) => ({
      ...prev,
      minimized: state.preferences.floatingWindow.minimized,
    }));
  }, [state.preferences.floatingWindow.minimized]);

  useEffect(() => {
    const onResize = () => {
      setGeometry((prev) =>
        clampFloatingWindowGeometry(prev, {
          width: window.innerWidth,
          height: window.innerHeight,
        }),
      );
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const prevCountRef = useRef(blocks.length);
  useEffect(() => {
    if (blocks.length > prevCountRef.current && notesContainerRef.current) {
      notesContainerRef.current.scrollTo({
        top: notesContainerRef.current.scrollHeight,
        behavior: "smooth",
      });
    }
    prevCountRef.current = blocks.length;
  }, [blocks.length]);

  useEffect(() => {
    const onMouseMove = (e: MouseEvent) => {
      const ds = dragStateRef.current;
      if (!ds) return;
      const dx = e.clientX - ds.startX;
      const dy = e.clientY - ds.startY;
      const viewport = {
        width: window.innerWidth,
        height: window.innerHeight,
      };
      if (ds.mode === "drag") {
        setGeometry(
          clampFloatingWindowGeometry(
            { ...ds.orig, x: ds.orig.x + dx, y: ds.orig.y + dy },
            viewport,
          ),
        );
      } else {
        setGeometry(
          clampFloatingWindowGeometry(
            {
              ...ds.orig,
              width: ds.orig.width + dx,
              height: ds.orig.height + dy,
            },
            viewport,
          ),
        );
      }
    };

    const onMouseUp = () => {
      if (!dragStateRef.current) return;
      dragStateRef.current = null;
      setGeometry((latest) => {
        onUpdateGeometry(latest);
        return latest;
      });
    };

    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
    return () => {
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
    };
  }, [onUpdateGeometry]);

  const startDrag = useCallback(
    (e: React.MouseEvent) => {
      const target = e.target as HTMLElement;
      if (target.closest("button, input, select, textarea, a")) return;
      e.preventDefault();
      dragStateRef.current = {
        mode: "drag",
        startX: e.clientX,
        startY: e.clientY,
        orig: geometry,
      };
    },
    [geometry],
  );

  const startResize = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      dragStateRef.current = {
        mode: "resize",
        startX: e.clientX,
        startY: e.clientY,
        orig: geometry,
      };
    },
    [geometry],
  );

  const toggleMinimize = useCallback(() => {
    setGeometry((prev) => {
      const next = clampFloatingWindowGeometry(
        { ...prev, minimized: !prev.minimized },
        { width: window.innerWidth, height: window.innerHeight },
      );
      onUpdateGeometry(next);
      return next;
    });
  }, [onUpdateGeometry]);

  if (!open) return null;

  const dashboardUrl = activeNote
    ? `${getApiBaseUrl()}/notes/${activeNote.id}`
    : `${getApiBaseUrl()}/dashboard`;

  const shortcutHint = state.preferences.enterToSaveEnabled
    ? "Enter to save"
    : `${state.preferences.alternativeCaptureShortcut || "Save"} to save`;

  const handleCreateNoteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newNoteTitle.trim()) return;
    setSavingAction(true);
    try {
      await onCreateNote(newNoteTitle.trim());
      setNewNoteTitle("");
      setCreatingNote(false);
      setNoteMenuOpen(false);
    } finally {
      setSavingAction(false);
    }
  };

  const handleRenameSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeNote || !renameTitle.trim()) return;
    setSavingAction(true);
    try {
      await onRenameNote(activeNote.id, renameTitle.trim());
      setRenamingNote(false);
    } finally {
      setSavingAction(false);
    }
  };

  const handleThoughtSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!thoughtText.trim()) return;
    setSavingAction(true);
    try {
      await onAddThought(thoughtText);
      setThoughtText("");
      setThoughtOpen(false);
    } finally {
      setSavingAction(false);
    }
  };

  const handleSaveBlockEdit = async (block: NoteBlock) => {
    if (!activeNote || !editingBlockContent.trim()) return;
    setSavingAction(true);
    try {
      await onUpdateBlock(activeNote.id, block.id, editingBlockContent);
      setEditingBlockId(null);
      setEditingBlockContent("");
    } finally {
      setSavingAction(false);
    }
  };

  return (
    <div
      className={`margin-theme-root ${isDark ? "dark" : ""}`}
      style={{
        position: "fixed",
        left: `${geometry.x}px`,
        top: `${geometry.y}px`,
        width: `${geometry.width}px`,
        height: geometry.minimized ? "48px" : `${geometry.height}px`,
        zIndex: 2147483647,
      }}
      data-testid="margin-floating-window"
    >
      <div className="relative flex h-full w-full flex-col overflow-hidden rounded-xl border-2 border-[var(--margin-ink)] bg-[var(--margin-bg)] text-[var(--margin-text)] shadow-brutal-lg transition-colors">
        {/* Header */}
        <header
          onMouseDown={startDrag}
          data-testid="margin-window-header"
          className="flex h-12 shrink-0 cursor-grab items-center justify-between gap-2 border-b border-[var(--margin-border)] bg-[var(--margin-surface)] px-3 active:cursor-grabbing select-none"
        >
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <img
              src={chrome.runtime.getURL("/icon/128.png")}
              alt="Sniply"
              className="h-6 w-6 shrink-0 rounded-md object-contain"
            />

            {renamingNote && activeNote ? (
              <form onSubmit={handleRenameSubmit} className="flex min-w-0 flex-1 items-center gap-1">
                <input
                  type="text"
                  value={renameTitle}
                  onChange={(e) => setRenameTitle(e.target.value)}
                  autoFocus
                  onKeyDown={(e) => {
                    if (e.key === "Escape") setRenamingNote(false);
                  }}
                  className="w-full rounded-md border border-[var(--margin-accent)] bg-[var(--margin-bg)] px-1.5 py-0.5 font-display text-xs font-semibold text-[var(--margin-text)] outline-none"
                />
                <button
                  type="submit"
                  className="rounded p-1 text-[#16A34A] hover:bg-[var(--margin-bg)]"
                  title="Save title"
                >
                  <Check className="h-3.5 w-3.5" />
                </button>
              </form>
            ) : (
              <div className="relative flex min-w-0 flex-1 items-center gap-1">
                <button
                  type="button"
                  onClick={() => setNoteMenuOpen((v) => !v)}
                  className="flex min-w-0 items-center gap-1 rounded-md px-1.5 py-1 text-left font-display text-xs font-bold tracking-tight text-[var(--margin-text)] hover:bg-[var(--margin-bg)] transition-colors"
                  title={activeNote?.title ?? "Select or create a note"}
                  data-testid="margin-note-selector"
                >
                  <span className="truncate">
                    {activeNote?.title ?? "No active note"}
                  </span>
                  <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[var(--margin-muted)]" />
                </button>
                {activeNote && (
                  <button
                    type="button"
                    onClick={() => {
                      setRenameTitle(activeNote.title);
                      setRenamingNote(true);
                    }}
                    className="rounded p-1 text-[var(--margin-muted)] hover:bg-[var(--margin-bg)] hover:text-[var(--margin-text)]"
                    title="Rename active note"
                  >
                    <Pencil className="h-3 w-3" />
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1">
            <SyncStatusBadge
              status={state.syncStatus}
              pendingCount={state.pendingCount}
              lastError={state.lastSyncError}
              onRetry={() => void onRetrySync()}
              compact
            />
            <button
              type="button"
              onClick={toggleMinimize}
              className="rounded-md p-1 text-[var(--margin-muted)] hover:bg-[var(--margin-bg)] hover:text-[var(--margin-text)]"
              title={geometry.minimized ? "Expand window (Alt+Shift+M)" : "Minimize window (Alt+Shift+M)"}
              aria-label={geometry.minimized ? "Expand window" : "Minimize window"}
              data-testid="margin-minimize-btn"
            >
              {geometry.minimized ? (
                <Maximize2 className="h-3.5 w-3.5" />
              ) : (
                <Minimize2 className="h-3.5 w-3.5" />
              )}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-md p-1 text-[var(--margin-muted)] hover:bg-[var(--margin-bg)] hover:text-[var(--margin-text)]"
              title="Close Sniply window"
              aria-label="Close Sniply window"
              data-testid="margin-close-btn"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </header>

        {/* Note selector dropdown */}
        {!geometry.minimized && noteMenuOpen && (
          <div className="border-b border-[var(--margin-border)] bg-[var(--margin-surface)] p-2.5 shadow-sm">
            <div className="mb-1.5 flex items-center justify-between">
              <span className="font-mono text-[10px] font-medium uppercase tracking-wider text-[var(--margin-muted)]">
                Switch note
              </span>
              <button
                type="button"
                onClick={() => {
                  setNewNoteTitle(document.title || "Reading Notes");
                  setCreatingNote((v) => !v);
                }}
                className="inline-flex items-center gap-1 rounded px-2 py-0.5 font-display text-[11px] font-semibold text-[var(--margin-accent)] hover:bg-[var(--margin-bg)]"
                data-testid="margin-new-note-trigger"
              >
                <Plus className="h-3 w-3" />
                New note
              </button>
            </div>

            {creatingNote && (
              <form onSubmit={handleCreateNoteSubmit} className="mb-2 flex items-center gap-1.5">
                <input
                  type="text"
                  value={newNoteTitle}
                  onChange={(e) => setNewNoteTitle(e.target.value)}
                  placeholder="Note title..."
                  autoFocus
                  className="flex-1 rounded-lg border border-[var(--margin-border)] bg-[var(--margin-bg)] px-2.5 py-1 text-xs text-[var(--margin-text)] outline-none focus:border-[var(--margin-accent)]"
                  data-testid="margin-new-note-input"
                />
                <button
                  type="submit"
                  disabled={savingAction}
                  className="rounded-lg border border-[var(--margin-ink)] bg-[var(--margin-accent)] px-2.5 py-1 font-display text-xs font-semibold text-white shadow-brutal-sm hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-none disabled:opacity-50"
                  data-testid="margin-new-note-submit"
                >
                  Create
                </button>
              </form>
            )}

            <div className="max-h-36 space-y-0.5 overflow-y-auto margin-scrollbar">
              {state.notes.length === 0 ? (
                <p className="py-2 text-center text-xs text-[var(--margin-muted)]">
                  No notes yet. Create one above.
                </p>
              ) : (
                state.notes.map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => {
                      void onSelectNote(n.id);
                      setNoteMenuOpen(false);
                    }}
                    className={`flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left text-xs transition-colors ${
                      n.id === activeNote?.id
                        ? "bg-[var(--margin-accent)]/10 font-semibold text-[var(--margin-accent)]"
                        : "hover:bg-[var(--margin-bg)] text-[var(--margin-text)]"
                    }`}
                  >
                    <span className="truncate">{n.title}</span>
                    <span className="ml-2 shrink-0 font-mono text-[10px] text-[var(--margin-muted)]">
                      {(n.blocks ?? []).filter((b) => !b.deletedAt).length}
                    </span>
                  </button>
                ))
              )}
            </div>
          </div>
        )}

        {!geometry.minimized && (
          <>
            {/* Conflict warning banner */}
            {state.conflicts.length > 0 && (
              <div className="flex items-start justify-between gap-2 border-b border-[#D97706]/30 bg-[#D97706]/10 px-3 py-2 text-[11px] text-[#D97706]">
                <div className="flex items-start gap-1.5">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>
                    Sync conflict detected. Local edits were preserved in a conflict copy.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => void onDismissConflict(state.conflicts[0]!.entityId)}
                  className="shrink-0 font-mono text-[10px] underline"
                >
                  Dismiss
                </button>
              </div>
            )}

            {/* Visible sync error banner */}
            {state.syncStatus === "failed" && state.lastSyncError && (
              <div className="flex items-start justify-between gap-2 border-b border-[#DC2626]/30 bg-[#DC2626]/10 px-3 py-1.5 text-[11px] text-[#DC2626]">
                <span className="line-clamp-2">{state.lastSyncError}</span>
                <button
                  type="button"
                  onClick={() => void onRetrySync()}
                  className="shrink-0 font-mono text-[10px] font-semibold underline"
                >
                  Retry
                </button>
              </div>
            )}

            {/* Saved notes area */}
            <div
              ref={notesContainerRef}
              className="flex-1 space-y-2.5 overflow-y-auto px-3 py-3 margin-scrollbar"
              data-testid="margin-saved-blocks"
            >
              {!activeNote ? (
                <div className="flex h-full flex-col items-center justify-center rounded-xl border border-dashed border-[var(--margin-border)] bg-[var(--margin-surface)] p-4 text-center">
                  <p className="font-serif text-lg italic text-[var(--margin-text)]">
                    Start a note for this page.
                  </p>
                  <p className="mt-1 text-[11px] text-[var(--margin-muted)]">
                    Highlight text to save right away, or start with the page title.
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      void onCreateNote(document.title || extractDomain(window.location.href) || "Reading Notes")
                    }
                    className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-[var(--margin-ink)] bg-[var(--margin-accent)] px-3 py-1.5 font-display text-xs font-semibold text-white shadow-brutal-sm transition-all hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-none"
                    data-testid="margin-create-from-page-btn"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Create note from page title
                  </button>
                </div>
              ) : blocks.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center rounded-xl border border-dashed border-[var(--margin-border)] p-4 text-center">
                  <p className="font-serif text-lg italic text-[var(--margin-text)]">
                    Ready to capture.
                  </p>
                  <p className="mt-1 text-[11px] text-[var(--margin-muted)]">
                    Select text on the page and press{" "}
                    <kbd className="rounded border border-[var(--margin-ink)]/30 bg-[var(--margin-surface)] px-1 py-0.5 font-mono text-[10px] text-[var(--margin-text)]">
                      Enter
                    </kbd>{" "}
                    to save.
                  </p>
                </div>
              ) : (
                blocks.map((block) => {
                  const isHighlight = block.type === "highlight";
                  const safeSourceUrl = sanitizeHttpUrl(block.sourceUrl);
                  const isEditing = editingBlockId === block.id;

                  return (
                    <article
                      key={block.id}
                      data-testid="margin-saved-block"
                      className={`group rounded-lg border p-2.5 text-xs transition-colors ${
                        isHighlight
                          ? "border-[var(--margin-border)] border-l-[3px] border-l-[var(--margin-accent)] bg-[var(--margin-surface)]"
                          : "border-[var(--margin-border)] bg-[var(--margin-surface)]/75"
                      }`}
                    >
                      <div className="mb-1 flex items-center justify-between gap-2">
                        <span className="font-mono text-[9px] font-semibold uppercase tracking-wider text-[var(--margin-muted)]">
                          {isHighlight ? "Highlight" : "Thought"}
                        </span>
                        <div className="flex items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingBlockId(block.id);
                              setEditingBlockContent(block.content);
                            }}
                            className="rounded p-0.5 text-[var(--margin-muted)] hover:bg-[var(--margin-bg)] hover:text-[var(--margin-text)]"
                            title="Edit block"
                            aria-label="Edit block"
                          >
                            <Pencil className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void onDeleteBlock(activeNote.id, block.id)}
                            className="rounded p-0.5 text-[var(--margin-muted)] hover:bg-[var(--margin-bg)] hover:text-[#DC2626]"
                            title="Delete block"
                            aria-label="Delete block"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      </div>

                      {isEditing ? (
                        <div className="space-y-1.5">
                          <textarea
                            value={editingBlockContent}
                            onChange={(e) => setEditingBlockContent(e.target.value)}
                            rows={3}
                            autoFocus
                            className="w-full rounded-md border border-[var(--margin-accent)] bg-[var(--margin-bg)] p-1.5 text-xs text-[var(--margin-text)] outline-none"
                          />
                          <div className="flex justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setEditingBlockId(null)}
                              className="rounded px-2 py-0.5 text-[11px] text-[var(--margin-muted)] hover:bg-[var(--margin-bg)]"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              disabled={savingAction}
                              onClick={() => void handleSaveBlockEdit(block)}
                              className="rounded border border-[var(--margin-ink)] bg-[var(--margin-accent)] px-2 py-0.5 font-display text-[11px] font-semibold text-white"
                            >
                              Save
                            </button>
                          </div>
                        </div>
                      ) : (
                        <p className="whitespace-pre-wrap break-words leading-relaxed text-[var(--margin-text)]">
                          {block.content}
                        </p>
                      )}

                      {isHighlight && (safeSourceUrl || block.sourceDomain) && (
                        <div className="mt-2 flex items-center justify-between gap-2 border-t border-[var(--margin-border)]/60 pt-1.5 font-mono text-[10px] text-[var(--margin-muted)]">
                          {safeSourceUrl ? (
                            <a
                              href={safeSourceUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex min-w-0 items-center gap-1 truncate hover:text-[var(--margin-accent)]"
                              title={block.sourceTitle ?? safeSourceUrl}
                            >
                              <span className="truncate">
                                {block.sourceDomain ?? extractDomain(safeSourceUrl)}
                                {block.sourceTitle ? ` · ${block.sourceTitle}` : ""}
                              </span>
                            </a>
                          ) : (
                            <span className="truncate">{block.sourceDomain}</span>
                          )}
                          <span className="shrink-0">{formatRelativeTime(block.createdAt)}</span>
                        </div>
                      )}
                      {!isHighlight && (
                        <div className="mt-1.5 text-right font-mono text-[10px] text-[var(--margin-muted)]">
                          {formatRelativeTime(block.createdAt)}
                        </div>
                      )}
                    </article>
                  );
                })
              )}
            </div>

            {/* Capture confirmation flash */}
            {captureFlash && (
              <div
                className="mx-3 mb-2 flex items-center gap-1.5 rounded-lg border border-[#16A34A]/40 bg-[#16A34A]/10 px-2.5 py-1 font-mono text-[10px] font-medium text-[#16A34A]"
                data-testid="margin-capture-flash"
              >
                <Sparkles className="h-3 w-3 shrink-0" />
                <span>{captureFlash}</span>
              </div>
            )}

            {/* Personal thought composer */}
            {thoughtOpen && (
              <form
                onSubmit={handleThoughtSubmit}
                className="mx-3 mb-2 rounded-lg border border-[var(--margin-ink)] bg-[var(--margin-surface)] p-2.5"
              >
                <textarea
                  value={thoughtText}
                  onChange={(e) => setThoughtText(e.target.value)}
                  placeholder="Write your personal thought…"
                  rows={2}
                  autoFocus
                  onKeyDown={(e) => {
                    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                      e.preventDefault();
                      void handleThoughtSubmit(e);
                    } else if (e.key === "Escape") {
                      setThoughtOpen(false);
                    }
                  }}
                  className="w-full resize-none bg-transparent text-xs text-[var(--margin-text)] placeholder-[var(--margin-muted)] outline-none"
                  data-testid="margin-thought-input"
                />
                <div className="mt-1.5 flex items-center justify-between">
                  <span className="font-mono text-[10px] text-[var(--margin-muted)]">
                    Ctrl/Cmd + Enter
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setThoughtOpen(false)}
                      className="rounded px-2 py-0.5 text-[11px] text-[var(--margin-muted)] hover:bg-[var(--margin-bg)]"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={savingAction || !thoughtText.trim()}
                      className="rounded-md border border-[var(--margin-ink)] bg-[var(--margin-accent)] px-2.5 py-1 font-display text-[11px] font-semibold text-white shadow-brutal-sm disabled:opacity-50"
                      data-testid="margin-thought-submit"
                    >
                      Add thought
                    </button>
                  </div>
                </div>
              </form>
            )}

            {/* Live selection preview area */}
            <div
              className="mx-3 mb-2.5 shrink-0 rounded-lg border-2 border-dashed border-[var(--margin-accent)]/60 bg-[var(--margin-surface)] p-2.5"
              data-testid="margin-selection-preview"
            >
              {selection ? (
                <>
                  <div className="mb-1 flex items-center justify-between">
                    <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--margin-accent)]">
                      Live preview
                    </span>
                    <span className="inline-flex items-center gap-1 font-mono text-[10px] text-[var(--margin-muted)]">
                      <CornerDownLeft className="h-2.5 w-2.5" />
                      {shortcutHint}
                    </span>
                  </div>
                  <p className="max-h-24 overflow-y-auto whitespace-pre-wrap break-words text-xs leading-relaxed text-[var(--margin-text)] margin-scrollbar">
                    {selection.text}
                  </p>
                  <div className="mt-2 flex items-center justify-end gap-1.5">
                    <button
                      type="button"
                      onClick={onClearSelection}
                      className="rounded-md border border-[var(--margin-border)] px-2 py-1 font-mono text-[10px] font-medium text-[var(--margin-muted)] hover:border-[var(--margin-ink)] hover:text-[var(--margin-text)]"
                      data-testid="margin-preview-cancel"
                    >
                      Esc
                    </button>
                    <button
                      type="button"
                      onClick={() => void onSaveSelection()}
                      className="rounded-md border border-[var(--margin-ink)] bg-[var(--margin-accent)] px-2.5 py-1 font-display text-[11px] font-semibold text-white shadow-brutal-sm transition-all hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-none"
                      data-testid="margin-preview-save"
                    >
                      Save
                    </button>
                  </div>
                </>
              ) : (
                <div className="flex items-center justify-between gap-2 py-0.5">
                  <p className="text-[11px] text-[var(--margin-muted)]">
                    Select text to preview.
                  </p>
                  <span className="shrink-0 font-mono text-[10px] text-[var(--margin-muted)]">
                    {shortcutHint}
                  </span>
                </div>
              )}
            </div>

            {/* Footer */}
            <footer className="flex shrink-0 items-center justify-between gap-2 border-t border-[var(--margin-border)] bg-[var(--margin-surface)] px-3 py-2 text-[11px]">
              <div className="flex items-center gap-2">
                <span className="font-mono text-[10px] font-medium text-[var(--margin-muted)]" data-testid="margin-block-count">
                  {blocks.length} {blocks.length === 1 ? "block" : "blocks"}
                </span>
                <SyncStatusBadge
                  status={state.syncStatus}
                  pendingCount={state.pendingCount}
                  lastError={state.lastSyncError}
                  onRetry={() => void onRetrySync()}
                />
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setThoughtOpen((v) => !v)}
                  className="inline-flex items-center gap-1 rounded-md border border-[var(--margin-border)] px-2 py-1 font-display text-[11px] font-semibold text-[var(--margin-text)] hover:border-[var(--margin-ink)] transition-colors"
                  title="Add personal thought"
                  data-testid="margin-add-thought-btn"
                >
                  <MessageSquarePlus className="h-3 w-3" />
                  Thought
                </button>
                <a
                  href={dashboardUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-md px-2 py-1 font-display text-[11px] font-semibold text-[var(--margin-accent)] hover:bg-[var(--margin-bg)] transition-colors"
                  title="Open full note in Sniply dashboard"
                >
                  Open
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            </footer>

            {/* Resize handle */}
            <div
              onMouseDown={startResize}
              title="Drag to resize"
              className="absolute bottom-0 right-0 h-3.5 w-3.5 cursor-nwse-resize opacity-50 hover:opacity-100"
              style={{
                background:
                  "linear-gradient(135deg, transparent 50%, var(--margin-muted) 50%)",
              }}
            />
          </>
        )}
      </div>
    </div>
  );
};
