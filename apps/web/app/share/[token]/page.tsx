import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { ExternalLink, Lock } from "lucide-react";
import { sanitizeHttpUrl } from "@margin/utils";
import { shareTokenSchema } from "@margin/validation";
import { ThemeToggle } from "@/components/ThemeToggle";
import { NoteBlockTiptap } from "@/components/editor/NoteBlockTiptap";
import { sha256Hex } from "@/lib/api/crypto";
import {
  mapPublicSharedNote,
  type DbNoteBlockRow,
  type DbNoteRow,
} from "@/lib/api/mappers";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Shared Note — Sniply",
  robots: {
    index: false,
    follow: false,
    nocache: true,
  },
};

export default async function SharedNotePage(context: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await context.params;

  if (!shareTokenSchema.safeParse(token).success) {
    return <SharedUnavailableState reason="This sharing link is invalid." />;
  }

  let sharedNote: ReturnType<typeof mapPublicSharedNote> | null = null;
  let unavailableReason = "This sharing link has been revoked or does not exist.";

  try {
    const serviceClient = createServiceRoleSupabaseClient();
    const tokenHash = sha256Hex(token);

    const { data: shareRow } = await serviceClient
      .from("shares")
      .select("id, note_id, expires_at, revoked_at")
      .eq("token_hash", tokenHash)
      .maybeSingle();

    if (!shareRow || shareRow.revoked_at !== null) {
      return <SharedUnavailableState reason={unavailableReason} />;
    }

    if (shareRow.expires_at && new Date(shareRow.expires_at).getTime() <= Date.now()) {
      unavailableReason = "This sharing link has expired.";
      return <SharedUnavailableState reason={unavailableReason} />;
    }

    const [noteRes, blocksRes] = await Promise.all([
      serviceClient
        .from("notes")
        .select("*")
        .eq("id", shareRow.note_id)
        .is("deleted_at", null)
        .maybeSingle(),
      serviceClient
        .from("note_blocks")
        .select("*")
        .eq("note_id", shareRow.note_id)
        .is("deleted_at", null)
        .order("position", { ascending: true }),
    ]);

    if (!noteRes.data) {
      return <SharedUnavailableState reason={unavailableReason} />;
    }

    sharedNote = mapPublicSharedNote(
      noteRes.data as DbNoteRow,
      (blocksRes.data ?? []) as DbNoteBlockRow[],
      shareRow.expires_at,
    );
  } catch {
    return (
      <SharedUnavailableState reason="Unable to load shared note. Check server configuration." />
    );
  }

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="border-b border-border bg-surface/80 backdrop-blur-sm">
        <div className="mx-auto flex h-14 max-w-3xl items-center justify-between px-6">
          <Link href="/" className="flex items-center gap-2">
            <Image
              src="/logo.png"
              alt="Sniply"
              width={28}
              height={28}
              className="h-7 w-7 object-contain"
            />
            <span className="font-display text-sm font-bold">Sniply</span>
          </Link>
          <div className="flex items-center gap-3">
            <span className="rounded-full border border-border bg-background px-2.5 py-0.5 text-[11px] text-muted">
              Read-only shared note
            </span>
            <ThemeToggle />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-6 py-12 space-y-8">
        <header className="space-y-2 border-b border-border pb-6">
          <h1 className="font-display text-2xl font-bold tracking-tight sm:text-4xl">
            {sharedNote.title}
          </h1>
          <p className="font-mono text-xs text-muted">
            Last updated {new Date(sharedNote.updatedAt).toLocaleDateString()}
            {sharedNote.expiresAt
              ? ` · Link expires ${new Date(sharedNote.expiresAt).toLocaleDateString()}`
              : ""}
          </p>
        </header>

        <div className="selection:bg-yellow-300 selection:text-zinc-950">
          {sharedNote.blocks.length === 0 ? (
            <p className="text-sm text-muted">This shared note has no blocks yet.</p>
          ) : (
            sharedNote.blocks.map((block) => {
              const safeUrl = sanitizeHttpUrl(block.sourceUrl);
              const isHighlight = block.type === "highlight";

              return (
                <article
                  key={block.id}
                  className={`py-1 ${
                    isHighlight
                      // ? "border-border border-l-4 border-l-accent bg-surface"
                      // : "border-border bg-surface/70"
                  }`}
                >
                  {(() => {
                    if (block.formatting?.richContent) {
                      return (
                        <NoteBlockTiptap
                          blockId={block.id}
                          blockType={block.type}
                          content={block.content}
                          formatting={block.formatting}
                          readOnly
                        />
                      );
                    }

                    const headingLvl =
                      block.formatting?.headingLevel ??
                      (block.type === "heading" ? 2 : undefined);

                    if (headingLvl) {
                      const headingClasses: Record<number, string> = {
                        1: "font-display text-2xl font-bold leading-snug",
                        2: "font-display text-xl font-bold leading-snug",
                        3: "font-display text-lg font-semibold leading-snug",
                        4: "font-display text-base font-semibold leading-snug",
                        5: "font-display text-sm font-semibold leading-normal",
                        6: "font-display text-xs font-semibold uppercase tracking-wide leading-normal",
                      };
                      const cls = headingClasses[headingLvl] ?? headingClasses[2]!;
                      return <p className={cls}>{block.content}</p>;
                    }
                    if (block.type === "code") {
                      return (
                        <pre className="overflow-x-auto rounded-lg border border-border bg-background p-3 font-mono text-xs">
                          <code>{block.content}</code>
                        </pre>
                      );
                    }
                    if (block.type === "bullet_list") {
                      return (
                        <ul className="list-disc space-y-1 pl-5 text-sm leading-relaxed">
                          {block.content.split("\n").map((line, i) => (
                            <li key={i}>{line}</li>
                          ))}
                        </ul>
                      );
                    }
                    if (block.type === "numbered_list") {
                      return (
                        <ol className="list-decimal space-y-1 pl-5 text-sm leading-relaxed">
                          {block.content.split("\n").map((line, i) => (
                            <li key={i}>{line}</li>
                          ))}
                        </ol>
                      );
                    }
                    return (
                      <p className="whitespace-pre-wrap text-sm leading-relaxed">
                        {block.content}
                      </p>
                    );
                  })()}

                  {/* {isHighlight && (safeUrl || block.sourceDomain) && (
                    <div className="mt-3 border-t border-border/60 pt-2.5 text-xs text-muted">
                      {safeUrl ? (
                        <a
                          href={safeUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 text-accent hover:underline"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                          <span>
                            {block.sourceTitle || block.sourceDomain || safeUrl}
                          </span>
                        </a>
                      ) : (
                        <span>{block.sourceDomain}</span>
                      )}
                    </div>
                  )} */}
                </article>
              );
            })
          )}
        </div>

        <footer className="border-t border-border pt-6 text-center text-xs text-muted">
          Shared via{" "}
          <Link href="/" className="font-medium text-accent hover:underline">
            Sniply
          </Link>{" "}
          &mdash; Read without interruptions.
        </footer>
      </main>
    </div>
  );
}

function SharedUnavailableState({ reason }: { reason: string }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="w-full max-w-md rounded-[12px] border border-border bg-surface p-8 text-center space-y-3">
        <Lock className="mx-auto h-8 w-8 text-muted" />
        <h1 className="text-lg font-semibold">Shared note unavailable</h1>
        <p className="text-xs leading-relaxed text-muted">{reason}</p>
        <Link
          href="/"
          className="inline-block rounded-[10px] bg-accent px-4 py-2 text-xs font-medium text-white hover:bg-accent-hover"
        >
          Go to Sniply
        </Link>
      </div>
    </div>
  );
}
