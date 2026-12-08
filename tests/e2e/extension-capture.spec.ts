import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { chromium, expect, test } from "@playwright/test";

const EXTENSION_PATH = path.resolve(
  __dirname,
  "../../apps/extension/.output/chrome-mv3",
);

test.describe("Margin Chrome Extension local capture flow", () => {
  test.skip(
    !fs.existsSync(EXTENSION_PATH),
    "Build the extension first with `pnpm build:extension` before running extension E2E.",
  );

  test("activates floating window, previews selected text, saves on Enter, persists on reload", async () => {
    // Serve a clean deterministic test article locally
    const server = http.createServer((_req, res) => {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(`
        <!doctype html>
        <html lang="en">
          <head><title>Local-First Software Architecture</title></head>
          <body style="font-family: sans-serif; padding: 48px;">
            <article>
              <h1>Local-First Software Architecture</h1>
              <p id="target-paragraph">Local-first software keeps user data on the client device first and synchronizes reliably in the background.</p>
              <input id="search-box" type="text" placeholder="Page search..." />
            </article>
          </body>
        </html>
      `);
    });

    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    const port = typeof address === "object" && address ? address.port : 0;
    const articleUrl = `http://127.0.0.1:${port}/article`;

    const userDataDir = fs.mkdtempSync(path.join(process.cwd(), ".pw-ext-"));
    const context = await chromium.launchPersistentContext(userDataDir, {
      headless: false,
      args: [
        `--disable-extensions-except=${EXTENSION_PATH}`,
        `--load-extension=${EXTENSION_PATH}`,
      ],
    });

    try {
      let [serviceWorker] = context.serviceWorkers();
      if (!serviceWorker) {
        serviceWorker = await context.waitForEvent("serviceworker");
      }
      const extensionId = serviceWorker.url().split("/")[2];

      const page = await context.newPage();
      await page.goto(articleUrl, { waitUntil: "domcontentloaded" });

      // Open Margin popup in a page or trigger toggle via extension popup
      const popupPage = await context.newPage();
      await popupPage.goto(`chrome-extension://${extensionId}/popup.html`);
      await popupPage.waitForLoadState("domcontentloaded");

      // Focus article tab & trigger floating window via background scripting
      await page.bringToFront();
      await serviceWorker.evaluate(async (targetUrl) => {
        const tabs = await chrome.tabs.query({ url: `${targetUrl}*` });
        const tabId = tabs[0]?.id;
        if (tabId) {
          await chrome.scripting.executeScript({
            target: { tabId },
            files: ["content-scripts/content.js"],
          });
          await chrome.storage.local.set({ margin_panel_open: true });
        }
      }, articleUrl);

      const floatingWindow = page.locator('[data-testid="margin-floating-window"]');
      await expect(floatingWindow).toBeVisible();

      // Select paragraph text on webpage using Selection API
      await page.evaluate(() => {
        const p = document.getElementById("target-paragraph")!;
        const range = document.createRange();
        range.selectNodeContents(p);
        const sel = window.getSelection()!;
        sel.removeAllRanges();
        sel.addRange(range);
        document.dispatchEvent(new Event("selectionchange"));
      });

      const preview = page.locator('[data-testid="margin-selection-preview"]');
      await expect(preview).toContainText("Local-first software keeps user data");

      // Press Enter to capture highlight
      await page.keyboard.press("Enter");

      const savedBlock = page.locator('[data-testid="margin-saved-block"]');
      await expect(savedBlock).toHaveCount(1);
      await expect(savedBlock).toContainText("Local-first software keeps user data");

      // Verify Enter inside an input field behaves normally and does NOT create a block
      await page.locator("#search-box").click();
      await page.keyboard.type("normal input");
      await page.keyboard.press("Enter");
      await expect(savedBlock).toHaveCount(1);

      // Refresh page and verify local persistence
      await page.reload({ waitUntil: "domcontentloaded" });
      await expect(page.locator('[data-testid="margin-floating-window"]')).toBeVisible();
      await expect(page.locator('[data-testid="margin-saved-block"]')).toHaveCount(1);
      await expect(page.locator('[data-testid="margin-saved-block"]')).toContainText(
        "Local-first software keeps user data",
      );
    } finally {
      await context.close();
      server.close();
      fs.rmSync(userDataDir, { recursive: true, force: true });
    }
  });
});
