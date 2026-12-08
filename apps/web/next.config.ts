import fs from "node:fs";
import path from "node:path";
import type { NextConfig } from "next";

function loadMonorepoRootEnv() {
  const rootDir = path.resolve(process.cwd(), "../..");
  const webDir = process.cwd();

  // Respect any .env* files already placed inside apps/web
  const localOverrides = new Set<string>();
  for (const file of [".env", ".env.local"]) {
    const webEnvPath = path.join(webDir, file);
    if (fs.existsSync(webEnvPath)) {
      for (const key of Object.keys(parseEnvFile(webEnvPath))) {
        localOverrides.add(key);
      }
    }
  }

  const rootEnvValues: Record<string, string> = {};
  for (const file of [".env", ".env.local"]) {
    const fullPath = path.join(rootDir, file);
    if (fs.existsSync(fullPath)) {
      Object.assign(rootEnvValues, parseEnvFile(fullPath));
    }
  }

  for (const [key, value] of Object.entries(rootEnvValues)) {
    if (!localOverrides.has(key) && process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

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
    if (key) {
      result[key] = value;
    }
  }
  return result;
}

loadMonorepoRootEnv();

const nextConfig: NextConfig = {
  env: {
    ...(process.env.NEXT_PUBLIC_SUPABASE_URL
      ? { NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL }
      : {}),
    ...(process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
      ? {
          NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:
            process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
        }
      : {}),
    ...(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
      ? { NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY }
      : {}),
    ...(process.env.NEXT_PUBLIC_APP_URL
      ? { NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL }
      : {}),
  },
  transpilePackages: [
    "@margin/types",
    "@margin/validation",
    "@margin/utils",
    "@margin/api-client",
  ],
  async headers() {
    return [
      {
        source: "/share/:path*",
        headers: [
          {
            key: "X-Robots-Tag",
            value: "noindex, nofollow, noarchive",
          },
          {
            key: "Cache-Control",
            value: "no-store, no-cache, must-revalidate, proxy-revalidate",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
