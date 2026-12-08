import Image from "next/image";
import Link from "next/link";
import { ArrowRight, CornerDownLeft, Lock } from "lucide-react";
import { DownloadExtensionSection } from "@/components/landing/DownloadExtensionSection";
import { ThemeToggle } from "@/components/ThemeToggle";

export default function LandingPage() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      {/* Navigation */}
      <header className="sticky top-0 z-30 border-b border-border bg-background/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-6">
          <Link href="/" className="flex items-center gap-2.5">
            <Image
              src="/logo.png"
              alt="Sniply"
              width={32}
              height={32}
              className="h-8 w-8 object-contain"
              priority
            />
            <span className="font-display text-lg font-bold tracking-tight">
              Sniply
            </span>
          </Link>

          <nav className="hidden items-center gap-7 text-sm font-medium text-muted md:flex">
            <a href="#download" className="hover:text-foreground transition-colors">
              Download
            </a>
            <Link href="/privacy" className="hover:text-foreground transition-colors">
              Privacy
            </Link>
          </nav>

          <div className="flex items-center gap-2.5">
            <ThemeToggle />
            <Link
              href="/sign-in"
              className="rounded-lg px-3 py-2 text-sm font-medium text-muted hover:text-foreground transition-colors"
            >
              Sign in
            </Link>
            <Link
              href="/sign-up"
              className="rounded-lg border-2 border-ink bg-foreground px-3.5 py-1.5 font-display text-xs font-semibold text-background transition-transform hover:-translate-y-0.5"
            >
              Get started
            </Link>
          </div>
        </div>
      </header>

      <main>
        {/* Hero */}
        <section className="mx-auto max-w-6xl px-6 pb-14 pt-14 md:pt-20">
          <div className="mx-auto max-w-3xl text-center">
            <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-ink/20 bg-surface px-3.5 py-1 font-mono text-[11px] font-medium uppercase tracking-wider text-muted">
              <span className="h-2 w-2 rounded-full bg-accent" />
              Capture-first reading companion
            </div>

            <h1 className="font-display text-4xl font-bold leading-[1.08] tracking-tight text-foreground sm:text-6xl">
              Read without interruptions.{" "}
              <span className="font-serif italic font-normal text-accent">
                Remember what matters.
              </span>
            </h1>

            <p className="mx-auto mt-5 max-w-xl text-base leading-relaxed text-muted sm:text-lg">
              Sniply lets you instantly capture, organize, and share notes from the web
              without interrupting your reading flow.
            </p>

            <div className="mt-8 flex flex-wrap items-center justify-center gap-3.5">
              <a
                href="#download"
                className="inline-flex items-center gap-2 rounded-xl border-2 border-ink bg-accent px-6 py-3 font-display text-sm font-semibold text-white shadow-brutal transition-all hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-none"
              >
                Download Extension
                <ArrowRight className="h-4 w-4" />
              </a>
              <Link
                href="/dashboard"
                className="inline-flex items-center gap-2 rounded-xl border border-border bg-surface px-6 py-3 font-display text-sm font-semibold text-foreground transition-colors hover:border-ink"
              >
                Open Web App
              </Link>
            </div>
          </div>

          {/* Product Preview */}
          <div className="mt-14 rounded-2xl border-2 border-ink bg-surface p-5 shadow-brutal-lg md:p-8">
            <div className="grid gap-6 lg:grid-cols-[1.2fr_0.95fr] lg:items-center">
              {/* Reader Article */}
              <div className="space-y-4 rounded-xl border border-border bg-background p-6">
                <div className="flex items-center justify-between font-mono text-[11px] text-muted">
                  <span>theatlantic-reader.org</span>
                  <span>ARTICLE</span>
                </div>
                <h2 className="font-serif text-2xl font-normal tracking-tight text-foreground sm:text-3xl">
                  Why Deep Reading Needs Zero Context Switching
                </h2>
                <p className="text-sm leading-relaxed text-muted">
                  Every time you jump between a browser tab and a separate notes app, your
                  train of thought resets. Keeping capture directly beside the text turns
                  reading into lasting memory.
                </p>
                <p className="text-sm leading-relaxed text-foreground">
                  <mark className="rounded bg-accent/15 px-1.5 py-0.5 text-foreground underline decoration-accent/60 decoration-2 underline-offset-4">
                    Great notes happen in the margin of what you are already reading—never
                    three windows away.
                  </mark>
                </p>
              </div>

              {/* Floating Sniply Window Mock */}
              <div className="rounded-xl border-2 border-ink bg-background shadow-brutal">
                <div className="flex h-11 items-center justify-between border-b border-border bg-surface px-3.5 rounded-t-[10px]">
                  <div className="flex items-center gap-2">
                    <Image
                      src="/logo.png"
                      alt="Sniply"
                      width={20}
                      height={20}
                      className="h-5 w-5 object-contain"
                    />
                    <span className="font-display text-xs font-semibold">
                      Reading Notes
                    </span>
                  </div>
                  <span className="font-mono text-[10px] font-medium uppercase text-success">
                    Synced
                  </span>
                </div>

                <div className="space-y-2.5 p-3.5">
                  <div className="rounded-lg border border-border border-l-[3px] border-l-accent bg-surface p-2.5 text-xs">
                    <span className="font-mono text-[10px] uppercase text-muted">
                      Highlight
                    </span>
                    <p className="mt-1 leading-relaxed text-foreground">
                      Capture quotes with automatic page title &amp; link attribution.
                    </p>
                  </div>

                  <div className="rounded-lg border border-border bg-surface/70 p-2.5 text-xs">
                    <span className="font-mono text-[10px] uppercase text-muted">
                      Thought
                    </span>
                    <p className="mt-1 leading-relaxed text-foreground">
                      Add your own notes inline right beneath any highlight.
                    </p>
                  </div>

                  <div className="rounded-lg border-2 border-dashed border-accent/60 bg-surface p-2.5 text-xs">
                    <div className="mb-1 flex items-center justify-between">
                      <span className="font-mono text-[10px] font-semibold uppercase text-accent">
                        Live preview
                      </span>
                      <span className="inline-flex items-center gap-1 font-mono text-[10px] text-muted">
                        <CornerDownLeft className="h-3 w-3" />
                        Enter to save
                      </span>
                    </div>
                    <p className="leading-relaxed text-foreground">
                      Great notes happen in the margin of what you are already
                      reading—never three windows away.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Minimal 3-Step Strip */}
        <section className="mx-auto max-w-6xl px-6 py-10">
          <div className="grid gap-4 md:grid-cols-3">
            {[
              {
                num: "01",
                title: "Select any text",
                text: "Highlight a sentence or paragraph on any webpage with mouse or keyboard.",
              },
              {
                num: "02",
                title: "Press Enter to save",
                text: "Saved locally in milliseconds with source link—even while offline.",
              },
              {
                num: "03",
                title: "Organize & share",
                text: "Refine with rich blocks, group into collections, search, or share via link.",
              },
            ].map((item) => (
              <div
                key={item.num}
                className="rounded-xl border border-border bg-surface p-5 transition-colors hover:border-ink"
              >
                <span className="font-mono text-xs font-semibold text-accent">
                  {item.num}
                </span>
                <h2 className="mt-1.5 font-display text-base font-semibold tracking-tight">
                  {item.title}
                </h2>
                <p className="mt-1 text-sm leading-relaxed text-muted">{item.text}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Download Extension Section */}
        <DownloadExtensionSection />
      </main>

      {/* Minimal Footer */}
      <footer className="border-t border-border py-8">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-6 text-xs text-muted sm:flex-row">
          <div className="flex items-center gap-2">
            <span className="font-display font-semibold text-foreground">Sniply</span>
            <span>&middot;</span>
            <span className="inline-flex items-center gap-1">
              <Lock className="h-3 w-3" />
              Private by default
            </span>
          </div>
          <div className="flex items-center gap-6 font-medium">
            <Link href="/privacy" className="hover:text-foreground">
              Privacy
            </Link>
            <Link href="/sign-in" className="hover:text-foreground">
              Sign in
            </Link>
            <Link href="/sign-up" className="hover:text-foreground">
              Sign up
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
