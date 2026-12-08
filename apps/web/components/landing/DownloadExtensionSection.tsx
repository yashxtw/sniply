"use client";

import React, { useState } from "react";
import Link from "next/link";
import { ArrowUpRight, Check, Chrome, Download, ShieldCheck } from "lucide-react";

export const DownloadExtensionSection: React.FC = () => {
  const [showBrowserNote, setShowBrowserNote] = useState(false);

  return (
    <section id="download" className="mx-auto max-w-6xl px-6 pb-20 pt-6">
      <div className="relative overflow-hidden rounded-2xl border-2 border-ink bg-surface p-8 shadow-brutal-lg md:p-12">
        <div className="grid gap-8 md:grid-cols-[1.2fr_0.8fr] md:items-center">
          <div className="space-y-4">
            <span className="inline-flex items-center gap-2 rounded-full border border-ink/20 bg-background px-3 py-1 font-mono text-[11px] font-medium uppercase tracking-wider text-foreground">
              <Chrome className="h-3.5 w-3.5 text-accent" />
              Browser Extension &middot; v0.1
            </span>

            <h2 className="font-display text-3xl font-bold tracking-tight sm:text-4xl">
              Download Sniply for{" "}
              <span className="font-serif italic font-normal text-accent">
                your browser.
              </span>
            </h2>

            <p className="max-w-lg text-sm leading-relaxed text-muted">
              Install once and capture from any article, documentation page, or blog in
              Google Chrome, Arc, Brave, or Microsoft Edge.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => setShowBrowserNote((v) => !v)}
                className="inline-flex items-center gap-2 rounded-xl border-2 border-ink bg-accent px-5 py-3 font-display text-sm font-semibold text-white shadow-brutal transition-all hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-none"
                data-testid="download-extension-btn"
              >
                <Download className="h-4 w-4" />
                Download for Chrome
              </button>

              <Link
                href="/sign-up"
                className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-background px-5 py-3 text-sm font-medium text-foreground transition-colors hover:border-ink"
              >
                Create free account
                <ArrowUpRight className="h-4 w-4" />
              </Link>
            </div>

            {showBrowserNote && (
              <div className="mt-4 rounded-xl border border-accent/40 bg-accent/5 p-4 text-xs leading-relaxed text-foreground">
                <p className="font-semibold text-accent">
                  Chrome Web Store listing is currently in review.
                </p>
                <p className="mt-1 text-muted">
                  Create your Sniply account now—your web workspace is live and ready, and
                  your highlights will sync automatically the moment you sign into the
                  extension.
                </p>
              </div>
            )}
          </div>

          <div className="grid gap-3 rounded-xl border border-border bg-background p-5">
            {[
              "Works offline & syncs automatically",
              "Zero ads, trackers, or page scraping",
              "Exports & shareable read-only links",
              "Light & dark theme support",
            ].map((item) => (
              <div key={item} className="flex items-center gap-2.5 text-sm">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-accent/15 text-accent">
                  <Check className="h-3.5 w-3.5" />
                </span>
                <span className="font-medium text-foreground">{item}</span>
              </div>
            ))}
            <div className="mt-2 flex items-center gap-2 border-t border-border pt-3 font-mono text-[11px] text-muted">
              <ShieldCheck className="h-3.5 w-3.5 text-success" />
              <span>Supported: Chrome · Arc · Brave · Edge</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
