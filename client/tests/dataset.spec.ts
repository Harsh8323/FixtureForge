import { expect, test } from "@playwright/test";

test("generated dataset traps focus, closes on Escape and restores its trigger", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Try playground" }).click();
  const trigger = page.getByRole("button", {
    name: "Generate data",
    exact: true,
  });
  await trigger.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Dataset generated" });
  await expect(dialog).toHaveAttribute("aria-modal", "true");
  const close = dialog.getByTitle("Close preview");
  await expect(close).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(dialog.getByRole("button", { name: "SQL" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(close).toBeFocused();
  for (let i = 0; i < 16; i++) {
    await page.keyboard.press("Tab");
    await expect(dialog.locator(":focus")).toHaveCount(1);
  }
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
  const more = page
    .getByTitle("More actions")
    .filter({ visible: true })
    .first();
  await more.click();
  await page.getByTitle("Preview", { exact: true }).click();
  await page
    .getByRole("dialog", { name: "Data preview" })
    .getByTitle("Close preview")
    .click();
  await expect(more).toBeFocused();
});

test.describe("touch preview", () => {
  test.use({
    viewport: { width: 375, height: 667 },
    hasTouch: true,
    isMobile: true,
  });
  test("generate, page through results and dismiss", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Try playground" }).tap();
    await page
      .getByRole("button", { name: "Generate data", exact: true })
      .tap();
    const dialog = page.getByRole("dialog", { name: "Dataset generated" });
    await expect(dialog).toBeInViewport();
    await dialog.getByTitle("Next page").tap();
    await expect(dialog).toContainText("Page 2 of 5");
    await dialog.getByTitle("Close preview").tap();
    await expect(dialog).toHaveCount(0);
  });
});
