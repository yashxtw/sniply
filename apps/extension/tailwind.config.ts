import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: "class",
  content: [
    "./entrypoints/**/*.{ts,tsx,html}",
    "./components/**/*.{ts,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        margin: {
          bg: "var(--margin-bg)",
          surface: "var(--margin-surface)",
          text: "var(--margin-text)",
          muted: "var(--margin-muted)",
          border: "var(--margin-border)",
          ink: "var(--margin-ink)",
          accent: "var(--margin-accent)",
          "accent-hover": "var(--margin-accent-hover)",
          success: "#16A34A",
          warning: "#D97706",
          error: "#DC2626",
        },
      },
      fontFamily: {
        sans: [
          '"Plus Jakarta Sans"',
          "Inter",
          "-apple-system",
          "BlinkMacSystemFont",
          '"Segoe UI"',
          "Roboto",
          "sans-serif",
        ],
        display: [
          '"Space Grotesk"',
          '"Plus Jakarta Sans"',
          "Inter",
          "-apple-system",
          "sans-serif",
        ],
        serif: ['"Instrument Serif"', "Georgia", '"Times New Roman"', "serif"],
        mono: [
          '"JetBrains Mono"',
          "ui-monospace",
          "SFMono-Regular",
          "Menlo",
          "Monaco",
          "Consolas",
          "monospace",
        ],
      },
      boxShadow: {
        "brutal-sm": "2px 2px 0px 0px var(--margin-brutal-shadow)",
        brutal: "4px 4px 0px 0px var(--margin-brutal-shadow)",
        "brutal-lg": "5px 5px 0px 0px var(--margin-brutal-shadow)",
      },
    },
  },
  plugins: [],
};

export default config;
