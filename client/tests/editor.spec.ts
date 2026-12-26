import { test, expect } from "@playwright/test";
test("build a relationship from scratch, pan and move a table", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByText("New project").click();
  await page.getByTitle("Add table").click();
  await page.getByLabel("Table name").fill("orders");
  const order = page.locator(".entity").last();
  const handle = order.locator(".handle");
  const before = (await handle.boundingBox())!;
  await page.mouse.move(before.x + 30, before.y + 15);
  await page.mouse.down();
  await page.mouse.move(before.x + 320, before.y + 120, { steps: 8 });
  await page.mouse.up();
  expect((await handle.boundingBox())!.x).toBeGreaterThan(before.x + 150);
  await order.getByRole("button", { name: "Add column" }).click();
  await page.getByLabel("Column name").fill("user_id");
  await page.locator(".inspector select").first().selectOption("Reference");
  await page.locator(".inspector select").last().selectOption("users");
  await expect(page.locator(".wires path")).toHaveCount(1);
  const line = page.locator(".wires path");
  const inside = await line.evaluate((el) => {
    const layer = el.closest("svg")!.getBoundingClientRect();
    const path = el.getBoundingClientRect();
    return (
      path.width > 10 &&
      path.left >= layer.left &&
      path.right <= layer.right &&
      path.top >= layer.top &&
      path.bottom <= layer.bottom
    );
  });
  expect(inside).toBe(true);
  await page
    .locator(".relations button")
    .filter({ hasText: "users.id" })
    .click();
  await expect(page.getByLabel("Table name")).toHaveValue("users");
  await expect(page.getByLabel("Column name")).toHaveValue("id");
  await page.getByText("Generate data").click();
  await page.getByText("orders (100)").click();
  await expect(page.locator("th").last()).toHaveText("user_id");
  await expect(page.locator("tbody tr")).toHaveCount(20);
});
test("all starter schemas generate", async ({ page }) => {
  await page.goto("/#templates");
  for (let i = 0; i < 4; i++) {
    await page.locator(".template").nth(i).click();
    await page.getByText("Generate data").click();
    await expect(page.getByText("Dataset generated")).toBeVisible();
    await page.getByTitle("Close preview").click();
    await page.getByTitle("Back", { exact: true }).click();
    await page
      .getByRole("navigation")
      .getByText("Templates", { exact: true })
      .click();
  }
});
