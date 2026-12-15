import { test, expect } from "./fixtures";

test.describe("Parikaram adversarial & resilience", () => {
  test("omnibox handles hostile inputs without unhandled errors", async ({ page }) => {
    await page.goto("/");
    const omnibox = page.locator('[data-omnibox="true"]');
    const payloads = [
      "javascript:alert(1)",
      "data:text/html,<img src=x onerror=alert(1)>",
      "file:///C:/Windows/System32/drivers/etc/hosts",
      "http://127.0.0.1:65535/%00%0d%0a",
      "https://example.com/?q=<script>alert(1)</script>",
      "\" onmouseover=alert(1) \"",
      "a".repeat(4096),
    ];

    for (const payload of payloads) {
      await omnibox.fill(payload);
      await omnibox.press("Enter");
      await expect(page.getByRole("button", { name: "About Parikaram" })).toBeVisible();
    }
  });

  test("command palette fuzz does not crash the shell", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Command palette" }).click();
    const input = page.getByRole("combobox", { name: "Search or run a command" });
    const payloads = ["", "   ", "////", "\u0000", "<svg onload=alert(1)>", "🧪".repeat(200), "New tab", "zzzz-not-found"];

    for (const payload of payloads) {
      await input.fill(payload);
      await expect(page.getByRole("listbox", { name: "Results" })).toBeVisible();
    }
  });

  test("chaos: rapid command palette toggling and theme switching remains stable", async ({ page }) => {
    await page.goto("/");
    for (let i = 0; i < 20; i++) {
      await page.keyboard.press("Control+K");
      await expect(page.getByRole("dialog", { name: "Command palette" })).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog", { name: "Command palette" })).toBeHidden();
    }

    const themes = ["Obsidian theme", "Nordic Calm theme", "Solar theme", "High Contrast theme"];
    for (let i = 0; i < 8; i++) {
      const name = themes[i % themes.length];
      const btn = page.getByRole("button", { name });
      if (await btn.isVisible()) await btn.click();
    }
    await expect(page.locator('[data-omnibox="true"]')).toBeVisible();
  });
});
