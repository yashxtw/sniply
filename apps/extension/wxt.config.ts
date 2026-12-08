import fs from "node:fs";
import path from "node:path";
import { defineConfig } from "wxt";

function parseEnvFile(filePath: string): Record<string, string> {
  const result: Record<string, string> = {};
  const content = fs.readFileSync(filePath, "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIndex = line.indexOf("=");
    if (eqIndex <= 0) continue;
    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (key) result[key] = value;
  }
  return result;
}

function loadRootPublicEnv(): Record<string, string> {
  const rootDir = path.resolve(__dirname, "../..");
  const extDir = __dirname;
  const combined: Record<string, string> = {};

  for (const file of [".env", ".env.local"]) {
    const rootPath = path.join(rootDir, file);
    if (fs.existsSync(rootPath)) Object.assign(combined, parseEnvFile(rootPath));
  }
  for (const file of [".env", ".env.local"]) {
    const extPath = path.join(extDir, file);
    if (fs.existsSync(extPath)) Object.assign(combined, parseEnvFile(extPath));
  }

  return combined;
}

const envMap = loadRootPublicEnv();
const publicApiUrl =
  process.env.WXT_PUBLIC_API_URL || envMap.WXT_PUBLIC_API_URL || "http://localhost:3000";
const publicSupabaseUrl =
  process.env.WXT_PUBLIC_SUPABASE_URL ||
  envMap.WXT_PUBLIC_SUPABASE_URL ||
  process.env.NEXT_PUBLIC_SUPABASE_URL ||
  envMap.NEXT_PUBLIC_SUPABASE_URL ||
  "";
const publicSupabaseKey =
  process.env.WXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
  envMap.WXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
  process.env.WXT_PUBLIC_SUPABASE_ANON_KEY ||
  envMap.WXT_PUBLIC_SUPABASE_ANON_KEY ||
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
  envMap.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
  "";

export default defineConfig({
  extensionApi: "chrome",
  modules: ["@wxt-dev/module-react"],
  vite: () => ({
    define: {
      "import.meta.env.WXT_PUBLIC_API_URL": JSON.stringify(publicApiUrl),
      "import.meta.env.WXT_PUBLIC_SUPABASE_URL": JSON.stringify(publicSupabaseUrl),
      "import.meta.env.WXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY": JSON.stringify(publicSupabaseKey),
    },
  }),
  hooks: {
    "build:manifestGenerated": (_wxt, manifest) => {
      if (Array.isArray(manifest.host_permissions)) {
        manifest.host_permissions = manifest.host_permissions.filter(
          (origin) => origin !== "http://*/*" && origin !== "https://*/*",
        );
      }
    },
  },
  manifest: {
    name: "Sniply",
    short_name: "Sniply",
    description:
      "Sniply lets you instantly capture, organize, and share notes from the web without interrupting your reading flow.",
    version: "0.1.0",
    permissions: ["storage", "alarms", "activeTab", "scripting", "identity"],
    host_permissions: [
      "http://localhost/*",
      "http://127.0.0.1/*",
      "https://*.supabase.co/*",
    ],
    optional_host_permissions: ["https://*/*", "http://*/*"],
    web_accessible_resources: [
      {
        resources: ["icon/128.png", "icon/logo.png"],
        matches: ["http://*/*", "https://*/*"],
      },
    ],
    commands: {
      "toggle-floating-window": {
        suggested_key: {
          default: "Alt+Shift+N",
        },
        description: "Toggle Sniply floating note-taking window",
      },
      "minimize-floating-window": {
        suggested_key: {
          default: "Alt+Shift+M",
        },
        description: "Minimize or expand Sniply floating note-taking window",
      },
    },
    icons: {
      16: "icon/16.png",
      32: "icon/32.png",
      48: "icon/48.png",
      128: "icon/128.png",
    },
    action: {
      default_title: "Sniply — Open capture controls",
    },
  },
});
