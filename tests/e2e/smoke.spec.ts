import { test, expect } from "./fixtures";

test.describe("Parikaram shell (functional)", () => {
  test("loads start surface with real controls and no overlay by default", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("button", { name: "About Parikaram" })).toBeVisible();
    await expect(page.locator('[data-omnibox="true"]')).toBeVisible();
    await expect(page.getByRole("button", { name: "Back" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Reload" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Open link" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Command palette" })).toBeVisible();
    await expect(page.getByRole("button", { name: "New tab" })).toBeVisible();
  });

  test("command palette opens, filters, and closes via Escape", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Command palette" }).click();
    const dialog = page.getByRole("dialog", { name: "Command palette" });
    await expect(dialog).toBeVisible();
    const input = page.getByRole("combobox", { name: "Search or run a command" });
    await expect(input).toBeFocused();
    await input.fill("New tab");
    await expect(page.getByRole("listbox", { name: "Results" })).toContainText("New tab");
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  });

  test("keyboard shortcut opens command palette (Ctrl/Cmd+K contract)", async ({ page }) => {
    await page.goto("/");
    await page.keyboard.press("Control+K");
    await expect(page.getByRole("dialog", { name: "Command palette" })).toBeVisible();
  });

  test("start-page quick action creates a tab through tauri IPC contract", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Open https://github.com" }).click();
    const tabs = await page.evaluate(() => (window as unknown as { __PARIKARAM_TEST_STATE__: { snapshot: { tabs: { url: string }[] } } }).__PARIKARAM_TEST_STATE__.snapshot.tabs);
    expect(tabs.some((t: { url: string }) => t.url === "https://github.com")).toBe(true);
  });
});
