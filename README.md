# Sniply — Capture-First Note-Taking Application

**Read → Select → Preview → Press Enter → Save → Continue Reading.**

Sniply lets you instantly capture, organize, and share notes from the web without interrupting your reading flow.

---

## Table of Contents

1. [Product Overview](#product-overview)
2. [Feature List](#feature-list)
3. [Architecture Overview](#architecture-overview)
4. [Technology Stack](#technology-stack)
5. [Repository Structure](#repository-structure)
6. [Prerequisites](#prerequisites)
7. [Installation](#installation)
8. [Environment Configuration](#environment-configuration)
9. [Supabase Setup & Database Migrations](#supabase-setup--database-migrations)
10. [Extension Authentication & Redirect URLs](#extension-authentication--redirect-urls)
11. [Running Locally](#running-locally)
12. [Loading the Unpacked Extension in Chrome](#loading-the-unpacked-extension-in-chrome)
13. [Testing](#testing)
14. [REST API Reference](#rest-api-reference)
15. [Synchronization Architecture](#synchronization-architecture)
16. [Security & Privacy](#security--privacy)
17. [Deployment](#deployment)
18. [Known Limitations](#known-limitations)
19. [Future Improvements](#future-improvements)

---

## Product Overview

Margin combines three tightly integrated parts:

1. **Chrome Browser Extension (Manifest V3 / WXT)** — Injects an isolated Shadow DOM floating window onto supported webpages. Selecting webpage text previews it immediately; pressing `Enter` saves it locally in milliseconds with source attribution and queues background synchronization.
2. **Next.js Web Dashboard** — Manage, organize, search, edit (via Tiptap over a canonical block model), favorite, trash, and share captured notes.
3. **Supabase Backend (PostgreSQL + Auth + RLS)** — Provides authentication, strict Row Level Security, full-text search indexes, idempotent sync endpoints, and cryptographically hashed read-only sharing links.

---

## Feature List

- **Zero-Friction Capture:** Live Selection API preview, `Enter`-to-save (with smart guards for inputs, textareas, IME composition, repeat keys, and interactive elements), `Escape`-to-cancel, and configurable alternative shortcut (`Alt+Shift+S`).
- **Floating Shadow DOM Window:** Draggable, resizable, minimizable (`Alt+Shift+M`), viewport-clamped, persistent geometry, light/dark themes, and zero layout interference on host pages.
- **Mixed Chronological Notes:** Append highlights from multiple websites and personal thoughts into the same active note without switching tabs.
- **Local-First Offline Queue:** Persists notes, blocks, and sync operations in `chrome.storage.local` with exponential backoff, Chrome Alarms retries, connectivity recovery, and explicit guest-to-account migration on sign-in.
- **Web Dashboard & Block Editor:** Tiptap-powered editing for highlights (retaining original source metadata), thoughts, headings, paragraphs, bullet lists, numbered lists, and code blocks; block reordering; debounced auto-save with unload protection.
- **Collections, Search & Trash:** Organize notes into collections (deleting a collection safely moves notes to unorganized), full-text search across titles/content/sources/collections, favorites, and soft-delete Trash with restore and permanent delete.
- **Private-by-Default Sharing:** High-entropy share tokens stored as SHA-256 hashes, optional expiration, link regeneration, instant revocation, `noindex` / `no-store` headers, and zero private account exposure.

---

## Architecture Overview

- **Single Canonical Block Model:** Both the extension and the Next.js/Tiptap editor persist the exact same `notes` + ordered `note_blocks` structure (`highlight`, `thought`, `paragraph`, `heading`, `bullet_list`, `numbered_list`, `code`), preventing dual-representation drift.
- **Shared Workspace Packages:** Types (`@margin/types`), Zod schemas (`@margin/validation`), shared utilities (`@margin/utils`), and the typed REST client (`@margin/api-client`) are shared across `apps/extension` and `apps/web`.
- **Trusted Extension Context Isolation:** Authentication tokens and `chrome.storage.local` sync queues live strictly in the Manifest V3 background service worker and extension pages—never inside content script state or host webpage URLs.

---

## Technology Stack

- **Browser Extension:** WXT, Chrome Manifest V3, React 19, TypeScript, Tailwind CSS, Shadow DOM, Chrome Storage / Runtime Messaging / Commands / Alarms / Scripting / Identity APIs
- **Web Application:** Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS, Radix UI primitives, Lucide icons, Tiptap, TanStack Query, Zod
- **Backend & Database:** Next.js Route Handlers, Supabase (PostgreSQL, Auth, Row Level Security)
- **Tooling & Testing:** pnpm workspaces, ESLint, Prettier, Vitest, Playwright

---

## Repository Structure

```text
margin/
├── apps/
│   ├── extension/
│   │   ├── assets/             # Shadow DOM Tailwind & theme tokens
│   │   ├── components/         # FloatingWindow, SyncStatusBadge
│   │   ├── entrypoints/
│   │   │   ├── background.ts   # MV3 service worker (storage, sync, auth, commands)
│   │   │   ├── content/        # Shadow DOM content script & Selection API listener
│   │   │   ├── options/        # Extension settings page
│   │   │   └── popup/          # Extension action popup
│   │   ├── public/icon/        # Extension icons (16, 32, 48, 128, SVG)
│   │   ├── services/           # auth.ts, storage.ts, sync.ts
│   │   ├── utils/              # messages.ts, selection.ts
│   │   └── wxt.config.ts
│   └── web/
│       ├── app/
│       │   ├── (auth)/         # sign-in, sign-up, forgot/reset password, callback, extension-auth
│       │   ├── (dashboard)/    # dashboard, notes/[id], settings
│       │   ├── api/            # Typed REST & sync Route Handlers
│       │   ├── privacy/        # Privacy Policy page
│       │   ├── share/[token]/  # Public read-only shared note page
│       │   └── page.tsx        # Landing page
│       ├── components/         # Dashboard, Editor (Tiptap), ShareDialog, Settings, UI
│       ├── lib/                # Supabase clients, auth, crypto, rate-limit, mappers, responses
│       └── middleware.ts       # Session refresh & protected route guard
├── packages/
│   ├── api-client/             # Typed REST & Sync client
│   ├── types/                  # Shared TypeScript interfaces
│   ├── utils/                  # Shared helpers (UUID, URL, selection, backoff, conflicts)
│   └── validation/             # Shared Zod schemas
├── supabase/
│   ├── migrations/             # 0001_initial_schema.sql, 0002_search_rpc.sql
│   └── seed.sql
├── tests/
│   ├── unit/                   # Vitest unit tests
│   ├── integration/            # Route handler integration tests
│   └── e2e/                    # Playwright browser & extension tests
├── .env.example
├── package.json
├── pnpm-workspace.yaml
├── playwright.config.ts
└── vitest.config.ts
```

---

## Prerequisites

- **Node.js** `>= 20.0.0`
- **pnpm** `>= 9.0.0`
- **Google Chrome** or a Chromium-based desktop browser
- **Supabase** project (for authentication, PostgreSQL database, and cloud sync)

---

## Installation

```bash
pnpm install
```

---

## Environment Configuration

Copy `.env.example` to `.env.local` inside `apps/web/` (for Next.js) and `.env` inside `apps/extension/` (for WXT builds):

```env
NEXT_PUBLIC_SUPABASE_URL=https://your-project-ref.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=your-supabase-anon-or-publishable-key
SUPABASE_SECRET_KEY=your-supabase-service-role-or-secret-key
NEXT_PUBLIC_APP_URL=http://localhost:3000

WXT_PUBLIC_API_URL=http://localhost:3000
WXT_PUBLIC_SUPABASE_URL=https://your-project-ref.supabase.co
WXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=your-supabase-anon-or-publishable-key

# Comma-separated allowed Chrome extension origins for production CORS
ALLOWED_EXTENSION_ORIGINS=chrome-extension://your-extension-id
```

> **Security note:** Never place `SUPABASE_SECRET_KEY` in `NEXT_PUBLIC_*` or `WXT_PUBLIC_*` variables. It is used strictly on the server for share token verification, single-use PKCE extension code exchange, and account deletion.

---

## Supabase Setup & Database Migrations

1. Create a new project in the [Supabase Dashboard](https://supabase.com/dashboard).
2. Open the **SQL Editor** (or use the Supabase CLI `supabase db push`) and execute the migrations in order:
   1. `supabase/migrations/0001_initial_schema.sql`
   2. `supabase/migrations/0002_search_rpc.sql`
3. Optionally, edit `supabase/seed.sql` with a valid `auth.users` UUID and run it for sample data.
4. In **Supabase → Authentication → URL Configuration**:
   - **Site URL:** `http://localhost:3000` (or your production Vercel URL)
   - **Redirect URLs:**
     - `http://localhost:3000/auth/callback`
     - `http://localhost:3000/reset-password`
     - `https://<your-extension-id>.chromiumapp.org/margin-auth` (for PKCE extension sign-in)

---

## Extension Authentication & Redirect URLs

Margin supports two Manifest V3-safe authentication methods from the extension popup:

1. **Direct Email/Password Sign-In:** Authenticates inside the trusted popup/background context via Supabase and persists the session in `chrome.storage.local` (never exposed to content scripts).
2. **Web PKCE Flow (`chrome.identity.launchWebAuthFlow`):**
   - Extension generates a PKCE `code_verifier` + `S256` `code_challenge` and opens `/extension-auth` with `redirect_uri = chrome.identity.getRedirectURL("margin-auth")`.
   - `/api/auth/extension/code` mints a single-use, 2-minute authorization code stored hashed in `extension_auth_codes`.
   - `/api/auth/extension/token` verifies the `code_verifier` and returns the session directly to the background worker—no tokens ever appear in webpage URLs.

### Extension Permissions

- `storage`, `alarms`, `activeTab`, `scripting`, `identity`
- `host_permissions`: `http://localhost/*`, `http://127.0.0.1/*`, `https://*.supabase.co/*`
- `optional_host_permissions`: `https://*/*`, `http://*/*` (requested only if the user opts into keeping the floating window open automatically across reloads on an external site)

> In production, set `ALLOWED_EXTENSION_ORIGINS=chrome-extension://<your-extension-id>` on the web app so CORS allows requests from your published extension ID, and set `WXT_PUBLIC_API_URL` to your deployed web app URL before building the extension.

---

## Running Locally

Available root commands from `package.json`:

| Command | Description |
| --- | --- |
| `pnpm install` | Install all workspace dependencies |
| `pnpm dev` | Run web app and extension dev servers in parallel |
| `pnpm dev:web` | Run Next.js dev server on `http://localhost:3000` |
| `pnpm dev:extension` | Run WXT extension watcher |
| `pnpm build` | Build all packages, extension, and web app |
| `pnpm build:web` | Build Next.js production app |
| `pnpm build:extension` | Build Chrome MV3 extension to `apps/extension/.output/chrome-mv3` |
| `pnpm lint` | Run ESLint across all workspace projects |
| `pnpm typecheck` | Run TypeScript type checking across all packages |
| `pnpm format` / `pnpm format:check` | Format or check formatting with Prettier |
| `pnpm test` | Run Vitest unit and integration tests |
| `pnpm test:e2e` | Run Playwright end-to-end tests |

---

## Loading the Unpacked Extension in Chrome

1. Build the extension:
   ```bash
   pnpm build:extension
   ```
2. Open `chrome://extensions` in Google Chrome.
3. Enable **Developer mode** (top-right toggle).
4. Click **Load unpacked** and select `apps/extension/.output/chrome-mv3`.
5. Open any supported `http://` or `https://` article, press **`Alt+Shift+N`** (or click the Margin toolbar icon → **Toggle Floating Note Window**), select text, and press **`Enter`** to save.

---

## Testing

### Unit & Integration Tests (Vitest)

```bash
pnpm test
```

- `tests/unit/selection-and-capture.test.ts` — Selection normalization, whitespace preservation, safe URL validation, unsupported page checks, viewport clamping, shortcut matching.
- `tests/unit/dom-capture.test.ts` — DOM element guards, Shadow DOM exclusion, Selection API extraction, and Enter-to-save interception conditions (`jsdom`).
- `tests/unit/sync-and-conflicts.test.ts` — Exponential backoff, HTTP error classification, queue deduplication, non-destructive conflict copying, sync status state machine, and runtime message validation.
- `tests/unit/validation-and-crypto.test.ts` — Zod schemas, `javascript:`/`data:` URL rejection, share token validation, SHA-256 hashing, and PKCE S256 verification.
- `tests/integration/api-routes.test.ts` — End-to-end API route tests covering auth enforcement, ownership isolation, collections, block reordering, search, trash, sharing + revocation, idempotent sync retries, and revision conflicts against an in-memory PostgreSQL/RLS harness.

### End-to-End Tests (Playwright)

Ensure the web app and extension are built first (`pnpm build`), then run:

```bash
pnpm test:e2e
```

- `tests/e2e/web-and-auth.spec.ts` — Landing page, Privacy Policy, and unauthenticated dashboard protection.
- `tests/e2e/extension-capture.spec.ts` — Launches a persistent Chromium context with the unpacked extension, opens a local test article, injects/opens the floating window, selects text, verifies live preview, presses `Enter`, checks that `Enter` inside `<input>` still behaves normally, and verifies persistence across page reload.

### Manual Verification Checklist (Live Supabase)

1. Configure `.env.local` and `.env` with your live Supabase project and apply both SQL migrations.
2. Sign up on `/sign-up`, verify email, and sign in on `/sign-in`.
3. Capture guest notes in the extension, sign in via the popup, and confirm the guest note migration prompt imports them cleanly.
4. Go offline in Chrome DevTools, capture highlights, reconnect, and verify status transitions (`Offline` → `Synchronizing` → `Synced`) with no duplicates.
5. Open the dashboard, edit blocks in Tiptap, test search/collections/favorites/trash, create a share link, open it in an incognito window, then revoke it and confirm access is blocked.

---

## REST API Reference

All responses follow a consistent envelope:

```json
{ "success": true, "data": {} }
```
```json
{ "success": false, "error": { "code": "NOTE_NOT_FOUND", "message": "..." } }
```

- **Notes:** `GET /api/notes`, `POST /api/notes`, `GET /api/notes/:id`, `PATCH /api/notes/:id`, `DELETE /api/notes/:id`, `POST /api/notes/:id/restore`, `DELETE /api/notes/:id/permanent`
- **Blocks:** `POST /api/notes/:id/blocks`, `PATCH /api/blocks/:id`, `DELETE /api/blocks/:id`, `POST /api/notes/:id/reorder`
- **Collections:** `GET /api/collections`, `POST /api/collections`, `PATCH /api/collections/:id`, `DELETE /api/collections/:id`
- **Search:** `GET /api/search?q=keyword&collectionId=...&favoritesOnly=true`
- **Sharing:** `POST /api/notes/:id/share`, `GET /api/notes/:id/shares`, `DELETE /api/shares/:id`, `GET /api/shared/:token`
- **Synchronization:** `POST /api/sync`, `GET /api/sync?cursor=...`
- **Auth & Account:** `POST /api/auth/extension/code`, `POST /api/auth/extension/token`, `DELETE /api/account`, `GET /api/health`

---

## Synchronization Architecture

1. **Local-First Write:** Captured blocks receive a client UUID and are saved to `chrome.storage.local` before any network call.
2. **Persistent Queue:** An operation (`UPSERT_NOTE`, `UPSERT_BLOCK`, `DELETE_BLOCK`, etc.) with a unique `operationId` is persisted to `margin_sync_queue`.
3. **Idempotent Push:** `POST /api/sync` checks `(user_id, operation_id)` in `sync_operations`; retries return `"duplicate"` without creating duplicate rows.
4. **Retries:** Transient errors schedule exponential backoff retries via `chrome.alarms` (`SYNC_ALARM_NAME`) plus immediate wakeup when `online` fires.
5. **Conflict Preservation:** If `baseRevision` lags behind the server `revision`, the server returns `"conflict"` without overwriting newer edits, and the extension preserves the local edits in a separate `"(Local conflict copy)"` note while notifying the user.
6. **Deletion Tombstones:** Soft-deleted notes and blocks propagate `deletedAt` tombstones during `GET /api/sync` incremental pulls so deleted content never reappears.

---

## Security & Privacy

- **Row Level Security** enabled on all tables; collection assignment ownership validated by trigger.
- **No Unsaved Selection Transmission:** Highlighted text stays strictly in local memory until the user presses `Enter` or clicks **Save**.
- **Safe Rendering & URLs:** Captured text is rendered as React text/safe Tiptap nodes (never raw HTML); URLs are validated to `http:` / `https:`.
- **CSRF & CORS:** Cookie mutations verify matching `Origin`/`Host`; `/api/*` CORS restricts origins via `ALLOWED_EXTENSION_ORIGINS`.
- **Rate Limiting & Payload Caps:** JSON payloads capped at 1 MB; sensitive auth/sync/share/account routes enforce sliding-window rate limits.
- **Account Deletion:** `DELETE /api/account` revokes all active shares and deletes the user + all cascaded cloud data.

---

## Deployment

### Web App & API (Vercel)

1. Import the repository in Vercel with Root Directory set to `apps/web` (or configure monorepo build command `pnpm build:web`).
2. Add environment variables (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, `NEXT_PUBLIC_APP_URL`, `ALLOWED_EXTENSION_ORIGINS`).
3. Deploy and verify `/api/health`.

### Chrome Extension (Chrome Web Store)

1. Set `WXT_PUBLIC_API_URL`, `WXT_PUBLIC_SUPABASE_URL`, and `WXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` to your production URLs.
2. Run `pnpm --filter @margin/extension zip` to produce the store-ready `.zip` bundle in `apps/extension/.output/`.
3. Upload to the Chrome Web Store Developer Dashboard and add the assigned `chrome-extension://<id>` origin to `ALLOWED_EXTENSION_ORIGINS` and Supabase Auth redirect URLs.

---

## Known Limitations

- Built-in browser PDF viewers, `chrome://` internal pages, Chrome Web Store pages, and restricted cross-origin iframes cannot run standard DOM Selection API content scripts.
- Rate limiting in `apps/web/lib/api/rate-limit.ts` uses in-memory sliding windows per serverless instance (sufficient for an MVP; upgradeable to Upstash/Postgres if strict global limits are required).
- Cloud sync and live Supabase Auth E2E tests require configuring a Supabase project in `.env` / `.env.local`.

## Future Improvements

- Text-quote anchoring restoration on revisited pages using stored `anchor_metadata`.
- Export notes to Markdown / JSON.
- Offline IndexedDB caching in the web dashboard.
