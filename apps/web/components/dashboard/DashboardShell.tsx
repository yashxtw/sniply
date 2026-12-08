"use client";

import React, { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Clock,
  FileText,
  Folder,
  LogOut,
  Menu,
  Pencil,
  Plus,
  Search,
  Settings,
  Share2,
  Star,
  Trash2,
  X,
} from "lucide-react";
import type { Collection } from "@margin/types";
import { ThemeToggle } from "@/components/ThemeToggle";
import { Button, Input } from "@/components/ui/primitives";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";
import { webApiClient } from "@/lib/web-api";

interface DashboardShellProps {
  children: React.ReactNode;
  userEmail?: string | null;
  userDisplayName?: string | null;
}

function HighlightedText({ text, query }: { text: string; query: string }) {
  if (!query.trim()) return <>{text}</>;
  const escaped = query.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const regex = new RegExp(`(${escaped})`, "gi");
  const parts = text.split(regex);
  return (
    <>
      {parts.map((part, i) =>
        part.toLowerCase() === query.trim().toLowerCase() ? (
          <mark
            key={i}
            className="rounded bg-accent/20 px-0.5 text-foreground font-medium"
          >
            {part}
          </mark>
        ) : (
          <React.Fragment key={i}>{part}</React.Fragment>
        ),
      )}
    </>
  );
}

export const DashboardShell: React.FC<DashboardShellProps> = ({
  children,
  userEmail,
  userDisplayName,
}) => {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();

  const currentView = searchParams.get("view") || "all";
  const currentCollectionId = searchParams.get("collection") || "";

  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchInput, setSearchInput] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchFavoritesOnly, setSearchFavoritesOnly] = useState(false);
  const [creatingCol, setCreatingCol] = useState(false);
  const [newColName, setNewColName] = useState("");
  const [editingColId, setEditingColId] = useState<string | null>(null);
  const [editingColName, setEditingColName] = useState("");

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(searchInput.trim());
    }, 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const collectionsQuery = useQuery({
    queryKey: ["collections"],
    queryFn: () => webApiClient.listCollections(),
  });

  const searchQuery = useQuery({
    queryKey: [
      "search",
      debouncedQuery,
      currentCollectionId || undefined,
      searchFavoritesOnly,
    ],
    queryFn: () =>
      webApiClient.search({
        q: debouncedQuery,
        collectionId: currentCollectionId || undefined,
        favoritesOnly: searchFavoritesOnly,
      }),
    enabled: debouncedQuery.length > 0,
  });

  const collections: Collection[] = collectionsQuery.data?.collections ?? [];

  const handleCreateNote = async () => {
    const res = await webApiClient.createNote({
      title: "Untitled Note",
      collectionId: currentCollectionId || null,
    });
    await queryClient.invalidateQueries({ queryKey: ["notes"] });
    router.push(`/notes/${res.note.id}`);
  };

  const handleCreateCollection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newColName.trim()) return;
    await webApiClient.createCollection({ name: newColName.trim() });
    setNewColName("");
    setCreatingCol(false);
    await queryClient.invalidateQueries({ queryKey: ["collections"] });
  };

  const handleRenameCollection = async (id: string) => {
    if (!editingColName.trim()) return;
    await webApiClient.updateCollection(id, editingColName.trim());
    setEditingColId(null);
    setEditingColName("");
    await queryClient.invalidateQueries({ queryKey: ["collections"] });
    await queryClient.invalidateQueries({ queryKey: ["notes"] });
  };

  const handleDeleteCollection = async (id: string) => {
    await webApiClient.deleteCollection(id);
    await queryClient.invalidateQueries({ queryKey: ["collections"] });
    await queryClient.invalidateQueries({ queryKey: ["notes"] });
    if (currentCollectionId === id) {
      router.push("/dashboard");
    }
  };

  const handleSignOut = async () => {
    const supabase = createBrowserSupabaseClient();
    await supabase.auth.signOut();
    router.push("/sign-in");
    router.refresh();
  };

  const navItems = [
    { key: "all", label: "All notes", href: "/dashboard", icon: FileText },
    { key: "recent", label: "Recent notes", href: "/dashboard?view=recent", icon: Clock },
    { key: "favorites", label: "Favorites", href: "/dashboard?view=favorites", icon: Star },
    { key: "shared", label: "Shared notes", href: "/dashboard?view=shared", icon: Share2 },
    { key: "trash", label: "Trash", href: "/dashboard?view=trash", icon: Trash2 },
  ];

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between p-4">
      <div className="space-y-6">
        <div className="flex items-center justify-between px-2">
          <Link href="/dashboard" className="flex items-center gap-2.5">
            <Image
              src="/logo.png"
              alt="Sniply"
              width={28}
              height={28}
              className="h-7 w-7 object-contain"
            />
            <span className="font-display text-sm font-bold tracking-tight">Sniply</span>
          </Link>
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            className="rounded p-1 text-muted md:hidden"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav className="space-y-0.5">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active =
              pathname === "/dashboard" &&
              !currentCollectionId &&
              currentView === item.key;
            return (
              <Link
                key={item.key}
                href={item.href}
                onClick={() => setMobileOpen(false)}
                className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] font-medium transition-colors ${
                  active
                    ? "bg-accent/10 text-accent"
                    : "text-muted hover:bg-background hover:text-foreground"
                }`}
              >
                <Icon className="h-4 w-4" />
                {item.label}
              </Link>
            );
          })}
        </nav>

        {/* Collections */}
        <div className="space-y-2">
          <div className="flex items-center justify-between px-2">
            <span className="font-mono text-[10px] font-medium uppercase tracking-wider text-muted">
              Collections
            </span>
            <button
              type="button"
              onClick={() => setCreatingCol((v) => !v)}
              className="rounded p-1 text-muted hover:bg-background hover:text-foreground"
              title="New collection"
              data-testid="new-collection-btn"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>

          {creatingCol && (
            <form onSubmit={handleCreateCollection} className="flex items-center gap-1.5 px-1">
              <Input
                value={newColName}
                onChange={(e) => setNewColName(e.target.value)}
                placeholder="Collection name"
                autoFocus
                className="h-8 text-xs"
                data-testid="new-collection-input"
              />
              <Button type="submit" size="sm" data-testid="new-collection-submit">
                Add
              </Button>
            </form>
          )}

          <div className="space-y-0.5">
            {collections.length === 0 ? (
              <p className="px-2 py-1 text-xs text-muted">No collections yet.</p>
            ) : (
              collections.map((col) => {
                const isSelected = currentCollectionId === col.id;
                const isEditing = editingColId === col.id;
                return (
                  <div
                    key={col.id}
                    className={`group flex items-center justify-between rounded-[10px] px-2.5 py-1.5 text-sm transition-colors ${
                      isSelected
                        ? "bg-accent/10 text-accent font-medium"
                        : "text-muted hover:bg-background hover:text-foreground"
                    }`}
                  >
                    {isEditing ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          void handleRenameCollection(col.id);
                        }}
                        className="flex flex-1 items-center gap-1"
                      >
                        <input
                          type="text"
                          value={editingColName}
                          onChange={(e) => setEditingColName(e.target.value)}
                          autoFocus
                          onBlur={() => setEditingColId(null)}
                          className="w-full rounded border border-accent bg-surface px-1.5 py-0.5 text-xs text-foreground outline-none"
                        />
                      </form>
                    ) : (
                      <Link
                        href={`/dashboard?collection=${col.id}`}
                        onClick={() => setMobileOpen(false)}
                        className="flex min-w-0 flex-1 items-center gap-2"
                      >
                        <Folder className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate text-xs">{col.name}</span>
                      </Link>
                    )}

                    <div className="flex items-center gap-1">
                      <span className="text-[11px] text-muted">
                        {col.noteCount ?? 0}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingColId(col.id);
                          setEditingColName(col.name);
                        }}
                        className="hidden rounded p-0.5 text-muted hover:text-foreground group-hover:inline-flex"
                        title="Rename collection"
                      >
                        <Pencil className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteCollection(col.id)}
                        className="hidden rounded p-0.5 text-muted hover:text-destructive group-hover:inline-flex"
                        title="Delete collection (notes stay unorganized)"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>

      <div className="space-y-1 border-t border-border pt-3">
        <Link
          href="/settings"
          onClick={() => setMobileOpen(false)}
          className={`flex items-center gap-2.5 rounded-[10px] px-3 py-2 text-sm font-medium transition-colors ${
            pathname === "/settings"
              ? "bg-accent/10 text-accent"
              : "text-muted hover:bg-background hover:text-foreground"
          }`}
        >
          <Settings className="h-4 w-4" />
          Settings
        </Link>
        <button
          type="button"
          onClick={() => void handleSignOut()}
          className="flex w-full items-center gap-2.5 rounded-[10px] px-3 py-2 text-sm font-medium text-muted hover:bg-background hover:text-foreground transition-colors"
        >
          <LogOut className="h-4 w-4" />
          Sign out
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-background text-foreground">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 border-r border-border bg-surface md:block">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <div className="w-64 border-r border-border bg-surface">
            {sidebarContent}
          </div>
          <div
            className="flex-1 bg-black/40"
            onClick={() => setMobileOpen(false)}
          />
        </div>
      )}

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Bar */}
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-4 border-b border-border bg-background/90 px-4 backdrop-blur-sm md:px-6">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="rounded-lg border border-border bg-surface p-2 text-muted md:hidden"
              aria-label="Open navigation"
            >
              <Menu className="h-4 w-4" />
            </button>

            {/* Global Search */}
            <div className="relative w-full max-w-md">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
              <input
                type="search"
                value={searchInput}
                onFocus={() => setSearchOpen(true)}
                onChange={(e) => {
                  setSearchInput(e.target.value);
                  setSearchOpen(true);
                }}
                placeholder="Search notes, highlights, sources, collections…"
                className="h-9 w-full rounded-[10px] border border-border bg-surface pl-9 pr-3 text-sm outline-none transition-colors focus:border-accent"
                data-testid="global-search-input"
              />

              {searchOpen && debouncedQuery.length > 0 && (
                <div className="absolute left-0 right-0 top-11 z-40 rounded-[12px] border border-border bg-surface p-3 shadow-xl">
                  <div className="mb-2 flex items-center justify-between">
                    <label className="inline-flex items-center gap-1.5 text-xs text-muted cursor-pointer">
                      <input
                        type="checkbox"
                        checked={searchFavoritesOnly}
                        onChange={(e) => setSearchFavoritesOnly(e.target.checked)}
                        className="accent-accent"
                      />
                      Favorites only
                    </label>
                    <button
                      type="button"
                      onClick={() => setSearchOpen(false)}
                      className="text-xs text-muted hover:text-foreground"
                    >
                      Close
                    </button>
                  </div>

                  {searchQuery.isLoading ? (
                    <p className="py-4 text-center text-xs text-muted">Searching…</p>
                  ) : (searchQuery.data?.results.length ?? 0) === 0 ? (
                    <p className="py-4 text-center text-xs text-muted">
                      No matching notes found for &ldquo;{debouncedQuery}&rdquo;.
                    </p>
                  ) : (
                    <div className="max-h-80 space-y-1.5 overflow-y-auto">
                      {searchQuery.data!.results.map((item) => (
                        <Link
                          key={item.note.id}
                          href={`/notes/${item.note.id}`}
                          onClick={() => setSearchOpen(false)}
                          className="block rounded-lg border border-transparent p-2.5 hover:border-border hover:bg-background transition-colors"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <p className="truncate text-sm font-medium">
                              <HighlightedText
                                text={item.note.title}
                                query={debouncedQuery}
                              />
                            </p>
                            <span className="shrink-0 text-[10px] uppercase text-muted">
                              {item.matchedFields.join(", ")}
                            </span>
                          </div>
                          {item.snippet && (
                            <p className="mt-1 line-clamp-2 text-xs text-muted">
                              <HighlightedText
                                text={item.snippet}
                                query={debouncedQuery}
                              />
                            </p>
                          )}
                        </Link>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <Button
              size="sm"
              onClick={() => void handleCreateNote()}
              data-testid="topbar-create-note"
            >
              <Plus className="h-4 w-4" />
              <span className="hidden sm:inline">New note</span>
            </Button>
            <ThemeToggle />
            <div
              className="hidden items-center gap-2 rounded-[10px] border border-border bg-surface px-2.5 py-1.5 text-xs sm:flex"
              title={userEmail ?? undefined}
            >
              <div className="flex h-5 w-5 items-center justify-center rounded-full bg-accent/15 text-[11px] font-semibold text-accent">
                {(userDisplayName || userEmail || "U").charAt(0).toUpperCase()}
              </div>
              <span className="max-w-[120px] truncate font-medium">
                {userDisplayName || userEmail || "Account"}
              </span>
            </div>
          </div>
        </header>

        <main className="flex-1 p-4 md:p-6">{children}</main>
      </div>
    </div>
  );
};
