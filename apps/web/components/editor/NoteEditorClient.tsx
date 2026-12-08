"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  CloudOff,
  ExternalLink,
  GripVertical,
  Loader2,
  MessageSquarePlus,
  RotateCcw,
  Share2,
  Star,
  Trash2,
} from "lucide-react";
import type { BlockFormatting, BlockType, NoteBlock } from "@margin/types";
import { formatRelativeTime, sanitizeHttpUrl } from "@margin/utils";
import { ShareDialog } from "@/components/sharing/ShareDialog";
import { Button } from "@/components/ui/primitives";
import { webApiClient } from "@/lib/web-api";
import { NoteBlockTiptap } from "./NoteBlockTiptap";

type AutoSaveStatus = "saved" | "saving" | "offline" | "error";

interface NoteEditorClientProps {
  noteId: string;
}

export const NoteEditorClient: React.FC<NoteEditorClientProps> = ({ noteId }) => {
  const router = useRouter();
  const queryClient = useQueryClient();

  const noteQuery = useQuery({
    queryKey: ["note", noteId],
    queryFn: () => webApiClient.getNote(noteId),
  });

  const collectionsQuery = useQuery({
    queryKey: ["collections"],
    queryFn: () => webApiClient.listCollections(),
  });

  const [title, setTitle] = useState("");
  const [blocks, setBlocks] = useState<NoteBlock[]>([]);
  const [collectionId, setCollectionId] = useState<string | null>(null);
  const [isFavorite, setIsFavorite] = useState(false);
  const [saveStatus, setSaveStatus] = useState<AutoSaveStatus>("saved");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [addingBlock, setAddingBlock] = useState(false);
  const [draggingBlockId, setDraggingBlockId] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState<{
    blockId: string;
    position: "before" | "after";
  } | null>(null);

  const initializedNoteIdRef = useRef<string | null>(null);
  const titleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const blockTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const pendingChangesRef = useRef<Set<string>>(new Set());

  const note = noteQuery.data?.note ?? null;
  const collections = collectionsQuery.data?.collections ?? [];

  useEffect(() => {
    if (!note) return;
    if (initializedNoteIdRef.current !== note.id) {
      initializedNoteIdRef.current = note.id;
      setTitle(note.title);
      setBlocks(note.blocks ?? []);
      setCollectionId(note.collectionId);
      setIsFavorite(note.isFavorite);
    }
  }, [note]);

  // Warn before unloading if there are pending unsaved edits
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (pendingChangesRef.current.size > 0 || saveStatus === "saving") {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [saveStatus]);

  // Flush offline status when connectivity changes
  useEffect(() => {
    const onOffline = () => {
      if (pendingChangesRef.current.size > 0) setSaveStatus("offline");
    };
    window.addEventListener("offline", onOffline);
    return () => window.removeEventListener("offline", onOffline);
  }, []);

  const markPending = (key: string) => {
    pendingChangesRef.current.add(key);
    setSaveStatus(navigator.onLine ? "saving" : "offline");
  };

  const markSaved = (key: string) => {
    pendingChangesRef.current.delete(key);
    if (pendingChangesRef.current.size === 0) {
      setSaveStatus("saved");
      setSaveError(null);
    }
  };

  const handleTitleChange = (nextTitle: string) => {
    setTitle(nextTitle);
    if (!nextTitle.trim()) return;
    markPending("title");
    if (titleTimerRef.current) clearTimeout(titleTimerRef.current);
    titleTimerRef.current = setTimeout(() => {
      void webApiClient
        .updateNote(noteId, { title: nextTitle.trim() })
        .then(() => {
          markSaved("title");
          void queryClient.invalidateQueries({ queryKey: ["notes"] });
        })
        .catch((err) => {
          setSaveStatus(navigator.onLine ? "error" : "offline");
          setSaveError(err instanceof Error ? err.message : "Failed to save title.");
        });
    }, 600);
  };

  const handleBlockChange = useCallback(
    (
      blockId: string,
      nextContent: string,
      nextType: BlockType,
      nextFormatting: BlockFormatting | null,
    ) => {
      setBlocks((prev) =>
        prev.map((b) =>
          b.id === blockId
            ? { ...b, content: nextContent, type: nextType, formatting: nextFormatting }
            : b,
        ),
      );

      markPending(`block:${blockId}`);
      const existingTimer = blockTimersRef.current.get(blockId);
      if (existingTimer) clearTimeout(existingTimer);

      const timer = setTimeout(() => {
        void webApiClient
          .updateBlock(blockId, {
            content: nextContent,
            type: nextType,
            formatting: nextFormatting,
          })
          .then(() => {
            markSaved(`block:${blockId}`);
            void queryClient.invalidateQueries({ queryKey: ["notes"] });
          })
          .catch((err) => {
            setSaveStatus(navigator.onLine ? "error" : "offline");
            setSaveError(
              err instanceof Error ? err.message : "Failed to save block changes.",
            );
          });
      }, 650);

      blockTimersRef.current.set(blockId, timer);
    },
    [queryClient],
  );

  const handleCycleHeading = useCallback(
    (block: NoteBlock) => {
      const currentLevel =
        block.formatting?.headingLevel ??
        (block.type === "heading" ? 2 : undefined);
      const nextLevel: 1 | 2 | 3 | 4 | 5 | 6 | undefined =
        currentLevel === undefined
          ? 6
          : currentLevel > 1
            ? ((currentLevel - 1) as 1 | 2 | 3 | 4 | 5 | 6)
            : undefined;

      const baseFormatting = { ...(block.formatting ?? {}) };
      if (nextLevel) {
        baseFormatting.headingLevel = nextLevel;
      } else {
        delete baseFormatting.headingLevel;
      }
      const nextFormatting: BlockFormatting | null =
        Object.keys(baseFormatting).length > 0 ? baseFormatting : null;

      const nextType: BlockType =
        block.type === "highlight" || block.type === "thought"
          ? block.type
          : nextLevel
            ? "heading"
            : "paragraph";

      setBlocks((prev) =>
        prev.map((b) =>
          b.id === block.id
            ? { ...b, type: nextType, formatting: nextFormatting }
            : b,
        ),
      );

      markPending(`block:${block.id}`);
      const existingTimer = blockTimersRef.current.get(block.id);
      if (existingTimer) clearTimeout(existingTimer);

      const timer = setTimeout(() => {
        void webApiClient
          .updateBlock(block.id, {
            type: nextType,
            formatting: nextFormatting,
          })
          .then(() => {
            markSaved(`block:${block.id}`);
            void queryClient.invalidateQueries({ queryKey: ["notes"] });
          })
          .catch((err) => {
            setSaveStatus(navigator.onLine ? "error" : "offline");
            setSaveError(
              err instanceof Error ? err.message : "Failed to save heading style.",
            );
          });
      }, 450);

      blockTimersRef.current.set(block.id, timer);
    },
    [queryClient],
  );

  const handleAddBlock = async (type: BlockType) => {
    setAddingBlock(true);
    try {
      const defaults: Record<BlockType, { content: string; formatting?: BlockFormatting }> = {
        thought: { content: "New personal thought…" },
        paragraph: { content: "New paragraph…" },
        heading: { content: "Section heading", formatting: { headingLevel: 2 } },
        bullet_list: { content: "First item", formatting: { items: ["First item"] } },
        numbered_list: { content: "First step", formatting: { items: ["First step"] } },
        code: { content: "// code snippet", formatting: { language: "typescript" } },
        highlight: { content: "Highlight" },
      };

      const res = await webApiClient.createBlock(noteId, {
        type,
        content: defaults[type].content,
        formatting: defaults[type].formatting ?? null,
      });
      setBlocks((prev) => [...prev, res.block]);
      setSaveStatus("saved");
      void queryClient.invalidateQueries({ queryKey: ["notes"] });
    } catch (err) {
      setSaveStatus("error");
      setSaveError(err instanceof Error ? err.message : "Failed to add block.");
    } finally {
      setAddingBlock(false);
    }
  };

  const handleDeleteBlock = async (blockId: string) => {
    setBlocks((prev) => prev.filter((b) => b.id !== blockId));
    setSaveStatus("saving");
    try {
      await webApiClient.deleteBlock(blockId);
      setSaveStatus("saved");
      void queryClient.invalidateQueries({ queryKey: ["notes"] });
    } catch (err) {
      setSaveStatus("error");
      setSaveError(err instanceof Error ? err.message : "Failed to delete block.");
      void noteQuery.refetch();
    }
  };

  const handleReorderBlocks = async (fromIndex: number, toIndex: number) => {
    if (
      fromIndex < 0 ||
      toIndex < 0 ||
      fromIndex >= blocks.length ||
      toIndex >= blocks.length ||
      fromIndex === toIndex
    ) {
      return;
    }

    const reordered = [...blocks];
    const [moved] = reordered.splice(fromIndex, 1);
    if (!moved) return;
    reordered.splice(toIndex, 0, moved);
    const withPos = reordered.map((b, i) => ({ ...b, position: i }));
    setBlocks(withPos);

    setSaveStatus("saving");
    try {
      await webApiClient.reorderBlocks(
        noteId,
        withPos.map((b) => b.id),
      );
      setSaveStatus("saved");
    } catch (err) {
      setSaveStatus("error");
      setSaveError(err instanceof Error ? err.message : "Failed to reorder blocks.");
    }
  };

  const handleCollectionChange = async (nextColId: string) => {
    const resolved = nextColId || null;
    setCollectionId(resolved);
    setSaveStatus("saving");
    try {
      await webApiClient.updateNote(noteId, { collectionId: resolved });
      setSaveStatus("saved");
      void queryClient.invalidateQueries({ queryKey: ["notes"] });
      void queryClient.invalidateQueries({ queryKey: ["collections"] });
    } catch {
      setSaveStatus("error");
    }
  };

  const handleToggleFavorite = async () => {
    const next = !isFavorite;
    setIsFavorite(next);
    setSaveStatus("saving");
    try {
      await webApiClient.updateNote(noteId, { isFavorite: next });
      setSaveStatus("saved");
      void queryClient.invalidateQueries({ queryKey: ["notes"] });
    } catch {
      setIsFavorite(!next);
      setSaveStatus("error");
    }
  };

  const handleMoveToTrash = async () => {
    await webApiClient.softDeleteNote(noteId);
    await queryClient.invalidateQueries({ queryKey: ["notes"] });
    router.push("/dashboard");
  };

  const handleRestore = async () => {
    await webApiClient.restoreNote(noteId);
    await noteQuery.refetch();
    await queryClient.invalidateQueries({ queryKey: ["notes"] });
  };

  if (noteQuery.isLoading) {
    return (
      <div className="mx-auto max-w-3xl space-y-4 py-8">
        <div className="h-10 w-2/3 animate-pulse rounded-lg bg-surface" />
        <div className="h-32 animate-pulse rounded-[12px] bg-surface" />
      </div>
    );
  }

  if (noteQuery.isError || !note) {
    return (
      <div className="mx-auto max-w-2xl rounded-[12px] border border-border bg-surface p-8 text-center space-y-3">
        <AlertCircle className="mx-auto h-8 w-8 text-destructive" />
        <h1 className="text-lg font-semibold">Note not found</h1>
        <p className="text-xs text-muted">
          This note may have been permanently deleted or you do not have access to it.
        </p>
        <Link href="/dashboard">
          <Button variant="secondary" size="sm">
            Back to Dashboard
          </Button>
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6 pb-16">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
        <div className="flex items-center gap-3">
          <Link
            href="/dashboard"
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs font-medium text-muted hover:text-foreground"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            All notes
          </Link>

          <div className="flex items-center gap-1.5 text-xs">
            {saveStatus === "saving" && (
              <span className="inline-flex items-center gap-1 text-accent">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Saving…
              </span>
            )}
            {saveStatus === "saved" && (
              <span className="inline-flex items-center gap-1 text-success">
                <CheckCircle2 className="h-3.5 w-3.5" />
                All changes saved
              </span>
            )}
            {saveStatus === "offline" && (
              <span className="inline-flex items-center gap-1 text-warning">
                <CloudOff className="h-3.5 w-3.5" />
                Offline changes pending
              </span>
            )}
            {saveStatus === "error" && (
              <span className="inline-flex items-center gap-1 text-destructive" title={saveError ?? undefined}>
                <AlertCircle className="h-3.5 w-3.5" />
                Unable to save
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={collectionId ?? ""}
            onChange={(e) => void handleCollectionChange(e.target.value)}
            aria-label="Move note to collection"
            className="h-8 rounded-lg border border-border bg-surface px-2.5 text-xs outline-none focus:border-accent"
          >
            <option value="">Unorganized</option>
            {collections.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>

          <Button
            size="sm"
            variant="secondary"
            onClick={() => void handleToggleFavorite()}
            aria-label="Toggle favorite"
          >
            <Star
              className={`h-3.5 w-3.5 ${isFavorite ? "text-warning" : "text-muted"}`}
              fill={isFavorite ? "currentColor" : "none"}
            />
            {isFavorite ? "Favorited" : "Favorite"}
          </Button>

          <Button
            size="sm"
            variant="secondary"
            onClick={() => setShareOpen(true)}
            data-testid="note-share-btn"
          >
            <Share2 className="h-3.5 w-3.5" />
            Share
          </Button>

          {note.deletedAt ? (
            <Button size="sm" onClick={() => void handleRestore()}>
              <RotateCcw className="h-3.5 w-3.5" />
              Restore
            </Button>
          ) : (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => void handleMoveToTrash()}
              title="Move note to trash"
            >
              <Trash2 className="h-3.5 w-3.5 text-destructive" />
            </Button>
          )}
        </div>
      </div>

      {/* Note Title */}
      <input
        type="text"
        value={title}
        onChange={(e) => handleTitleChange(e.target.value)}
        placeholder="Note title…"
        data-testid="note-title-input"
        className="w-full bg-transparent font-display text-2xl font-bold tracking-tight text-foreground outline-none placeholder:text-muted selection:bg-yellow-300 selection:text-zinc-950 sm:text-3xl"
      />

      {/* Blocks */}
      <div
        data-testid="note-editor-blocks"
        className="select-text selection:bg-yellow-300 selection:text-zinc-950"
      >
        {blocks.length === 0 ? (
          <div className="rounded-[12px] border border-dashed border-border bg-surface p-8 text-center text-xs text-muted">
            This note has no blocks yet. Add a personal thought, heading, paragraph, list, or
            code block below, or capture highlights with the Chrome extension.
          </div>
        ) : (
          blocks.map((block, index) => {
            const isHighlight = block.type === "highlight";
            const safeSourceUrl = sanitizeHttpUrl(block.sourceUrl);
            const isDragging = draggingBlockId === block.id;
            const isDropBefore =
              dragOver?.blockId === block.id && dragOver.position === "before";
            const isDropAfter =
              dragOver?.blockId === block.id && dragOver.position === "after";

            return (
              <div
                key={block.id}
                data-testid="note-editor-block"
                onDragOver={(e) => {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = "move";
                  const rect = e.currentTarget.getBoundingClientRect();
                  const position =
                    e.clientY - rect.top < rect.height / 2 ? "before" : "after";
                  setDragOver((prev) =>
                    prev?.blockId === block.id && prev.position === position
                      ? prev
                      : { blockId: block.id, position },
                  );
                }}
                onDragLeave={(e) => {
                  const related = e.relatedTarget as Node | null;
                  if (!related || !e.currentTarget.contains(related)) {
                    setDragOver((prev) => (prev?.blockId === block.id ? null : prev));
                  }
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  const draggedId =
                    draggingBlockId || e.dataTransfer.getData("text/plain");
                  const fromIndex = blocks.findIndex((b) => b.id === draggedId);
                  const rect = e.currentTarget.getBoundingClientRect();
                  const position =
                    e.clientY - rect.top < rect.height / 2 ? "before" : "after";
                  let insertIndex = position === "after" ? index + 1 : index;
                  if (fromIndex !== -1 && fromIndex < insertIndex) {
                    insertIndex -= 1;
                  }
                  setDraggingBlockId(null);
                  setDragOver(null);
                  if (fromIndex !== -1) {
                    void handleReorderBlocks(fromIndex, insertIndex);
                  }
                }}
                className={`group border-b py-1 transition-all ${
                  isDragging ? "opacity-45 scale-[0.99]" : ""
                } ${isDropBefore ? "border-t-2 border-t-accent" : ""} ${
                  isDropAfter ? "border-b-2 border-b-accent" : ""
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.effectAllowed = "move";
                      e.dataTransfer.setData("text/plain", block.id);
                      const rowEl = e.currentTarget.closest(
                        '[data-testid="note-editor-block"]',
                      );
                      if (rowEl instanceof HTMLElement) {
                        e.dataTransfer.setDragImage(rowEl, 16, 16);
                      }
                      setDraggingBlockId(block.id);
                    }}
                    onDragEnd={() => {
                      setDraggingBlockId(null);
                      setDragOver(null);
                    }}
                    className="mt-1 shrink-0 cursor-grab rounded p-0.5 text-muted opacity-0 transition-opacity hover:bg-background hover:text-foreground active:cursor-grabbing group-hover:opacity-100 focus-visible:opacity-100"
                    title="Drag to reorder"
                    aria-label="Drag to reorder block"
                  >
                    <GripVertical className="h-3 w-3" />
                  </button>

                  <div className="min-w-0 flex-1">
                    <NoteBlockTiptap
                      blockId={block.id}
                      blockType={block.type}
                      content={block.content}
                      formatting={block.formatting}
                      onChange={(nextContent, nextType, nextFormatting) =>
                        handleBlockChange(block.id, nextContent, nextType, nextFormatting)
                      }
                    />
                  </div>

                  <div className="flex shrink-0 items-center gap-2 pt-0.5 text-muted opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                    {/* <span className="font-mono text-[10px] font-medium uppercase tracking-wider text-muted/60 select-none">
                      {block.type.replace("_", " ")}
                    </span> */}
                    <button
                      type="button"
                      onClick={() => handleCycleHeading(block)}
                      className="inline-flex h-5 w-5 items-center justify-center rounded border border-border bg-background font-mono text-[10px] font-semibold text-foreground hover:border-accent hover:text-accent"
                      title="Cycle heading level (p → h6 → h5 → h4 → h3 → h2 → h1 → p)"
                      aria-label={`Block style ${
                        block.formatting?.headingLevel
                          ? `h${block.formatting.headingLevel}`
                          : block.type === "heading"
                            ? "h2"
                            : "p"
                      }, click to cycle`}
                      data-testid="block-heading-cycle-btn"
                    >
                      {block.formatting?.headingLevel
                        ? `h${block.formatting.headingLevel}`
                        : block.type === "heading"
                          ? "h2"
                          : "p"}
                    </button>

                    <span className="font-mono text-[10px] whitespace-nowrap">
                      {formatRelativeTime(block.createdAt)}
                    </span>

                    <div className="flex items-center gap-1 pr-1">
                      {isHighlight && safeSourceUrl && (
                        <a
                          href={safeSourceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="rounded p-0.5 text-accent hover:bg-background"
                          title={block.sourceTitle || block.sourceDomain || safeSourceUrl}
                          aria-label="Open source URL"
                        >
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      )}

                      <button
                        type="button"
                        onClick={() => void handleDeleteBlock(block.id)}
                        className="rounded p-0.5 text-muted hover:bg-background hover:text-destructive"
                        title="Delete block"
                        aria-label="Delete block"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Add Block Controls */}
      <div className="flex flex-wrap items-center gap-2 rounded-[12px] border border-border bg-surface p-3">
        <span className="mr-1 text-xs font-medium text-muted">Add block:</span>
        <Button
          size="sm"
          variant="secondary"
          disabled={addingBlock}
          onClick={() => void handleAddBlock("thought")}
          data-testid="editor-add-thought"
        >
          <MessageSquarePlus className="h-3.5 w-3.5" />
          Thought
        </Button>
      </div>

      <ShareDialog
        noteId={noteId}
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        onShareChanged={() => {
          void queryClient.invalidateQueries({ queryKey: ["notes"] });
        }}
      />
    </div>
  );
};
