import React, { useEffect, useState } from "react";
import { Check, Keyboard, Shield } from "lucide-react";
import type {
  ExtensionPreferences,
  ExtensionStateSnapshot,
  ThemePreference,
} from "@margin/types";
import { DEFAULT_PREFERENCES } from "../../services/storage";
import type { ExtensionResponse } from "../../utils/messages";

export const OptionsApp: React.FC = () => {
  const [prefs, setPrefs] = useState<ExtensionPreferences>(DEFAULT_PREFERENCES);
  const [savedToast, setSavedToast] = useState(false);

  useEffect(() => {
    void chrome.runtime
      .sendMessage({ type: "MARGIN_GET_STATE" })
      .then((res: ExtensionResponse<ExtensionStateSnapshot>) => {
        if (res?.ok && res.data?.preferences) {
          setPrefs(res.data.preferences);
        }
      });
  }, []);

  const updatePrefs = async (patch: Partial<ExtensionPreferences>) => {
    const next = { ...prefs, ...patch };
    setPrefs(next);
    await chrome.runtime.sendMessage({
      type: "MARGIN_UPDATE_PREFS",
      payload: patch,
    });
    setSavedToast(true);
    window.setTimeout(() => setSavedToast(false), 1800);
  };

  const isDark =
    prefs.theme === "dark" ||
    (prefs.theme === "system" &&
      window.matchMedia?.("(prefers-color-scheme: dark)").matches);

  return (
    <div
      className={`margin-theme-root min-h-screen bg-[var(--margin-bg)] text-[var(--margin-text)] ${
        isDark ? "dark" : ""
      }`}
    >
      <main className="mx-auto max-w-2xl px-6 py-10 space-y-6">
        <header className="flex items-center justify-between border-b border-[var(--margin-border)] pb-4">
          <div className="flex items-center gap-3">
            <img
              src={chrome.runtime.getURL("/icon/128.png")}
              alt="Sniply"
              className="h-9 w-9 shrink-0 rounded-xl object-contain"
            />
            <div>
              <h1 className="font-display text-lg font-bold tracking-tight">
                Sniply Extension Settings
              </h1>
              <p className="text-xs text-[var(--margin-muted)]">
                Configure capture shortcuts, theme, and privacy behavior.
              </p>
            </div>
          </div>
          {savedToast && (
            <span className="inline-flex items-center gap-1 rounded-md border border-[#16A34A]/30 bg-[#16A34A]/10 px-2.5 py-1 font-mono text-xs font-medium text-[#16A34A]">
              <Check className="h-3.5 w-3.5" />
              Saved
            </span>
          )}
        </header>

        {/* Appearance */}
        <section className="rounded-[12px] border border-[var(--margin-border)] bg-[var(--margin-surface)] p-5 space-y-3">
          <h2 className="text-sm font-semibold">Appearance</h2>
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-medium">Theme</p>
              <p className="text-[11px] text-[var(--margin-muted)]">
                Applies to the floating capture window and popup.
              </p>
            </div>
            <select
              value={prefs.theme}
              onChange={(e) =>
                void updatePrefs({ theme: e.target.value as ThemePreference })
              }
              className="rounded-lg border border-[var(--margin-border)] bg-[var(--margin-bg)] px-3 py-1.5 text-xs outline-none focus:border-[var(--margin-accent)]"
            >
              <option value="system">System default</option>
              <option value="light">Light</option>
              <option value="dark">Dark</option>
            </select>
          </div>
        </section>

        {/* Capture & Shortcuts */}
        <section className="rounded-[12px] border border-[var(--margin-border)] bg-[var(--margin-surface)] p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Keyboard className="h-4 w-4 text-[var(--margin-accent)]" />
            <h2 className="text-sm font-semibold">Capture & Shortcuts</h2>
          </div>

          <label className="flex items-center justify-between gap-4 cursor-pointer">
            <div>
              <p className="text-xs font-medium">Press Enter to save selection</p>
              <p className="text-[11px] text-[var(--margin-muted)]">
                Intercepts Enter only when the floating window is active and webpage text is selected. Never interferes with inputs or forms.
              </p>
            </div>
            <input
              type="checkbox"
              checked={prefs.enterToSaveEnabled}
              onChange={(e) =>
                void updatePrefs({ enterToSaveEnabled: e.target.checked })
              }
              className="h-4 w-4 accent-[var(--margin-accent)]"
            />
          </label>

          <label className="flex items-center justify-between gap-4 cursor-pointer">
            <div>
              <p className="text-xs font-medium">Clear webpage selection after saving</p>
              <p className="text-[11px] text-[var(--margin-muted)]">
                Automatically deselects the captured webpage text once saved.
              </p>
            </div>
            <input
              type="checkbox"
              checked={prefs.autoClearPageSelection}
              onChange={(e) =>
                void updatePrefs({ autoClearPageSelection: e.target.checked })
              }
              className="h-4 w-4 accent-[var(--margin-accent)]"
            />
          </label>

          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="text-xs font-medium">Alternative capture shortcut</p>
              <p className="text-[11px] text-[var(--margin-muted)]">
                Useful on sites where Enter has custom behavior (e.g. Alt+Shift+S).
              </p>
            </div>
            <select
              value={prefs.alternativeCaptureShortcut}
              onChange={(e) =>
                void updatePrefs({ alternativeCaptureShortcut: e.target.value })
              }
              className="rounded-lg border border-[var(--margin-border)] bg-[var(--margin-bg)] px-3 py-1.5 text-xs outline-none focus:border-[var(--margin-accent)]"
            >
              <option value="Alt+Shift+S">Alt+Shift+S</option>
              <option value="Ctrl+Shift+Enter">Ctrl+Shift+Enter</option>
              <option value="Alt+Enter">Alt+Enter</option>
              <option value="">Disabled</option>
            </select>
          </div>

          <div className="rounded-lg border border-[var(--margin-border)] bg-[var(--margin-bg)] p-3 text-xs space-y-1">
            <p className="font-medium">Global browser shortcuts</p>
            <p className="text-[11px] text-[var(--margin-muted)]">
              Default: <code className="font-mono">Alt+Shift+N</code> to toggle window,{" "}
              <code className="font-mono">Alt+Shift+M</code> to minimize. Customize in Chrome at{" "}
              <button
                type="button"
                onClick={() =>
                  void chrome.tabs.create({ url: "chrome://extensions/shortcuts" })
                }
                className="text-[var(--margin-accent)] underline"
              >
                chrome://extensions/shortcuts
              </button>
              .
            </p>
          </div>
        </section>

        {/* Privacy */}
        <section className="rounded-[12px] border border-[var(--margin-border)] bg-[var(--margin-surface)] p-5 space-y-2">
          <div className="flex items-center gap-2">
            <Shield className="h-4 w-4 text-[var(--margin-accent)]" />
            <h2 className="text-sm font-semibold">Privacy & Permissions</h2>
          </div>
          <p className="text-xs leading-relaxed text-[var(--margin-muted)]">
            Sniply never collects browsing history, passwords, form inputs, or entire webpages. Selections remain local in your browser until you explicitly press Enter or click Save.
          </p>
        </section>
      </main>
    </div>
  );
};
