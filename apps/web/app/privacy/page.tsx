import Link from "next/link";
import { ArrowLeft, Shield } from "lucide-react";

export default function PrivacyPage() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <div className="mx-auto max-w-3xl px-6 py-12 space-y-8">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Sniply
        </Link>

        <header className="space-y-2 border-b border-border pb-6">
          <div className="inline-flex items-center gap-2 font-mono text-xs font-semibold uppercase tracking-wider text-accent">
            <Shield className="h-4 w-4" />
            Privacy Policy
          </div>
          <h1 className="font-display text-3xl font-bold tracking-tight">
            How Sniply handles your data
          </h1>
          <p className="text-sm text-muted">
            Sniply is built for distraction-free reading without surveillance, third-party
            trackers, or background scraping.
          </p>
        </header>

        <section className="space-y-3">
          <h2 className="text-lg font-semibold">1. What data we collect</h2>
          <p className="text-sm leading-relaxed text-muted">
            When you create an account, we store your email address and optional display name
            through Supabase Authentication. When you explicitly save a highlight or personal
            thought, we store the captured text, note title, optional collection assignment, and
            source attribution metadata (page title, page URL, domain, and capture timestamp).
          </p>
          <p className="text-sm leading-relaxed text-muted">
            We <strong>never</strong> upload unsaved text selections, full webpage contents,
            browsing history, passwords, or form inputs. Sniply includes zero third-party
            analytics or advertising trackers.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-lg font-semibold">2. Why data is collected</h2>
          <p className="text-sm leading-relaxed text-muted">
            Your captured notes and metadata are used solely to persist your personal knowledge
            base, synchronize across the Chrome extension and web dashboard, power full-text
            search on your own notes, and render notes you explicitly choose to share.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-lg font-semibold">3. How notes are stored</h2>
          <p className="text-sm leading-relaxed text-muted">
            In the browser extension, notes are saved locally first in{" "}
            <code className="font-mono text-xs">chrome.storage.local</code>. When you sign in,
            notes synchronize over HTTPS to PostgreSQL on Supabase, protected by strict Row
            Level Security policies so only your authenticated account can read or modify your
            private data.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-lg font-semibold">4. How sharing works</h2>
          <p className="text-sm leading-relaxed text-muted">
            All notes are private by default. When you enable sharing for a note, Sniply
            generates a high-entropy random token and stores only its SHA-256 hash. Anyone with
            the active link can view a read-only version of that specific note without exposing
            your account details or other notes. Shared pages include{" "}
            <code className="font-mono text-xs">noindex</code> directives and{" "}
            <code className="font-mono text-xs">no-store</code> cache headers. Revoking or
            expiring a link immediately blocks further access.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-lg font-semibold">5. Browser extension permissions</h2>
          <ul className="list-disc space-y-1.5 pl-5 text-sm text-muted">
            <li>
              <strong>storage</strong>: Persist local notes, preferences, and the offline sync
              queue.
            </li>
            <li>
              <strong>alarms</strong>: Schedule background synchronization retries when offline or
              after transient failures.
            </li>
            <li>
              <strong>activeTab &amp; scripting</strong>: Mount the floating Shadow DOM note
              window only when you explicitly activate Sniply on a webpage.
            </li>
            <li>
              <strong>identity</strong>: Support secure PKCE authorization-code sign-in.
            </li>
            <li>
              <strong>Optional host permissions</strong>: Requested only if you choose to keep
              the floating window open automatically across page reloads on a specific site.
            </li>
          </ul>
        </section>

        <section className="space-y-3">
          <h2 className="text-lg font-semibold">6. Deleting your data</h2>
          <p className="text-sm leading-relaxed text-muted">
            You can move individual notes to Trash or permanently delete them at any time. From
            the Settings page in your dashboard, you can permanently delete your entire Sniply
            account, which removes all cloud notes, blocks, collections, sync logs, and revokes
            all sharing links.
          </p>
        </section>
      </div>
    </div>
  );
}
