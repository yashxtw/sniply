import { expect, test } from "@playwright/test";

test.describe("Web application landing, privacy, and auth guards", () => {
  test("renders landing page with hero copy and extension download section", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(
      page.getByRole("heading", {
        name: /Read without interruptions\./i,
      }),
    ).toBeVisible();
    await expect(page.getByTestId("download-extension-btn")).toBeVisible();
  });

  test("renders privacy policy page", async ({ page }) => {
    await page.goto("/privacy");
    await expect(
      page.getByRole("heading", { name: "How Sniply handles your data" }),
    ).toBeVisible();
    await expect(page.getByText("1. What data we collect")).toBeVisible();
  });

  test("redirects unauthenticated dashboard visitors to sign-in", async ({ page }) => {
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/sign-in/);
    await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();
  });
});
