"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  BookOpen,
  Folder,
  LayoutGrid,
  List as ListIcon,
  Plus,
  RotateCcw,
  Share2,
  Star,
  Trash2,
} from "lucide-react";
import type { Note, NoteSortOption } from "@margin/types";
import { formatRelativeTime } from "@margin/utils";
import { Button } from "@/components/ui/primitives";
import { webApiClient } from "@/lib/web-api";

export const DashboardClient: React.FC = () => {
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();

  const rawView = searchParams.get("view") || "all";
  const filter = (
    ["all", "recent", "favorites", "shared", "trash"].includes(rawView)
      ? rawView
      : "all"
  ) as "all" | "recent" | "favorites" | "shared" | "trash";
  const collectionId = searchParams.get("collection") || undefined;

  const [sort, setSort] = useState<NoteSortOption>("recently_updated");
  const [layout, setLayout] = useState<"grid" | "list">("grid");
  const [confirmPermanentId, setConfirmPermanentId] = useState<string | null>(null);

  const notesQuery = useQuery({
    queryKey: ["notes", filter, collectionId, sort],
    queryFn: () =>
      webApiClient.listNotes({
        filter,
        collectionId,
        sort,
      }),
  });

  const favoriteMutation = useMutation({
    mutationFn: (note: Note) =>
      webApiClient.updateNote(note.id, { isFavorite: !note.isFavorite }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["notes"] });
    },
  });

  const trashMutation = useMutation({
    mutationFn: (noteId: string) => webApiClient.softDeleteNote(noteId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["notes"] });
      void queryClient.invalidateQueries({ queryKey: ["collections"] });
    },
  });

  const restoreMutation = useMutation({
    mutationFn: (noteId: string) => webApiClient.restoreNote(noteId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["notes"] });
      void queryClient.invalidateQueries({ queryKey: ["collections"] });
    },
  });

  const permanentDeleteMutation = useMutation({
    mutationFn: (noteId: string) => webApiClient.permanentDeleteNote(noteId),
    onSuccess: () => {
      setConfirmPermanentId(null);
      void queryClient.invalidateQueries({ queryKey: ["notes"] });
    },
  });

  const handleCreateNote = async () => {
    const res = await webApiClient.createNote({
      title: "Untitled Note",
      collectionId: collectionId ?? null,
    });
    await queryClient.invalidateQueries({ queryKey: ["notes"] });
    router.push(`/notes/${res.note.id}`);
  };

  const notes = notesQuery.data?.notes ?? [];

  const headingLabel = collectionId
    ? "Collection Notes"
    : {
        all: "All Notes",
        recent: "Recent Notes",
        favorites: "Favorites",
        shared: "Shared Notes",
        trash: "Trash",
      }[filter];

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border/70 pb-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight">
            {headingLabel}
          </h1>
          <p className="mt-0.5 font-mono text-[11px] text-muted">
            {notes.length} {notes.length === 1 ? "note" : "notes"}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <select
            value={sort}
            onChange={(e) => setSort(e.target.value as NoteSortOption)}
            aria-label="Sort notes"
            className="h-9 rounded-[10px] border border-border bg-surface px-3 text-xs outline-none focus:border-accent"
          >
            <option value="recently_updated">Recently updated</option>
            <option value="recently_created">Recently created</option>
            <option value="title_asc">Title (A–Z)</option>
            <option value="oldest_first">Oldest first</option>
          </select>

          <div className="inline-flex rounded-[10px] border border-border bg-surface p-0.5">
            <button
              type="button"
              onClick={() => setLayout("grid")}
              className={`rounded-lg p-1.5 ${
                layout === "grid" ? "bg-background text-foreground" : "text-muted"
              }`}
              aria-label="Grid view"
            >
              <LayoutGrid className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setLayout("list")}
              className={`rounded-lg p-1.5 ${
                layout === "list" ? "bg-background text-foreground" : "text-muted"
              }`}
              aria-label="List view"
            >
              <ListIcon className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Loading */}
      {notesQuery.isLoading && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3, 4, 5, 6].map((idx) => (
            <div
              key={idx}
              className="h-44 animate-pulse rounded-[12px] border border-border bg-surface p-5"
            />
          ))}
        </div>
      )}

      {/* Error */}
      {notesQuery.isError && (
        <div className="flex items-center justify-between rounded-[12px] border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4" />
            <span>
              {notesQuery.error instanceof Error
                ? notesQuery.error.message
                : "Failed to load notes."}
            </span>
          </div>
          <Button size="sm" variant="secondary" onClick={() => void notesQuery.refetch()}>
            Retry
          </Button>
        </div>
      )}

      {/* Empty */}
      {!notesQuery.isLoading && !notesQuery.isError && notes.length === 0 && (
        <div className="flex flex-col items-center justify-center rounded-[12px] border border-dashed border-border bg-surface px-6 py-16 text-center">
          <BookOpen className="h-8 w-8 text-muted" />
          <h2 className="mt-3 text-base font-semibold">
            {filter === "trash" ? "Trash is empty" : "No notes here yet"}
          </h2>
          <p className="mt-1 max-w-sm text-xs text-muted">
            {filter === "trash"
              ? "Deleted notes will appear here so you can restore or permanently delete them."
              : "Capture highlights from any webpage with the Sniply Chrome extension or create a note directly."}
          </p>
          {filter !== "trash" && (
            <Button className="mt-4" onClick={() => void handleCreateNote()}>
              <Plus className="h-4 w-4" />
              Create note
            </Button>
          )}
        </div>
      )}

      {/* Notes Grid / List */}
      {!notesQuery.isLoading && !notesQuery.isError && notes.length > 0 && (
        <div
          className={
            layout === "grid"
              ? "grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
              : "space-y-3"
          }
        >
          {notes.map((note) => (
            <article
              key={note.id}
              data-testid="dashboard-note-card"
              className="group flex flex-col justify-between rounded-xl border border-border bg-surface p-5 transition-all hover:border-ink/40 hover:shadow-sm"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <Link
                    href={`/notes/${note.id}`}
                    className="line-clamp-2 font-display text-base font-semibold tracking-tight text-foreground hover:text-accent transition-colors"
                  >
                    {note.title}
                  </Link>
                  {filter !== "trash" && (
                    <button
                      type="button"
                      onClick={() => favoriteMutation.mutate(note)}
                      className={`shrink-0 rounded p-1 transition-colors ${
                        note.isFavorite
                          ? "text-warning"
                          : "text-muted opacity-60 hover:opacity-100"
                      }`}
                      aria-label={note.isFavorite ? "Unfavorite note" : "Favorite note"}
                    >
                      <Star
                        className="h-4 w-4"
                        fill={note.isFavorite ? "currentColor" : "none"}
                      />
                    </button>
                  )}
                </div>

                <p className="mt-2 line-clamp-3 text-xs leading-relaxed text-muted">
                  {note.previewText || "Empty note — click to add content."}
                </p>
              </div>

              <div className="mt-4 space-y-2.5 border-t border-border/60 pt-3">
                <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted">
                  <span>
                    {note.blockCount ?? 0}{" "}
                    {(note.blockCount ?? 0) === 1 ? "block" : "blocks"}
                  </span>
                  {note.collectionName && (
                    <span className="inline-flex items-center gap-1 rounded-md bg-background px-1.5 py-0.5 border border-border">
                      <Folder className="h-3 w-3" />
                      {note.collectionName}
                    </span>
                  )}
                  {note.hasActiveShare && (
                    <span className="inline-flex items-center gap-1 rounded-md bg-accent/10 px-1.5 py-0.5 text-accent">
                      <Share2 className="h-3 w-3" />
                      Shared
                    </span>
                  )}
                  {(note.sourceDomains ?? []).slice(0, 2).map((dom) => (
                    <span
                      key={dom}
                      className="rounded bg-background px-1.5 py-0.5 border border-border"
                    >
                      {dom}
                    </span>
                  ))}
                </div>

                <div className="flex items-center justify-between text-[11px] text-muted">
                  <span>{formatRelativeTime(note.updatedAt)}</span>
                  {filter === "trash" ? (
                    <div className="flex items-center gap-1.5">
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => restoreMutation.mutate(note.id)}
                      >
                        <RotateCcw className="h-3 w-3" />
                        Restore
                      </Button>
                      {confirmPermanentId === note.id ? (
                        <Button
                          size="sm"
                          variant="danger"
                          onClick={() => permanentDeleteMutation.mutate(note.id)}
                        >
                          Confirm Delete
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setConfirmPermanentId(note.id)}
                        >
                          Delete forever
                        </Button>
                      )}
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => trashMutation.mutate(note.id)}
                      className="rounded p-1 text-muted opacity-0 transition-opacity hover:text-destructive group-hover:opacity-100"
                      title="Move to trash"
                      aria-label="Move to trash"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
};
