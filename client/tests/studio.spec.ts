import { test, expect } from "@playwright/test";

test("storefront samples, related rows, modes and filters", async ({
  page,
}) => {
  await page.goto("/#templates");
  await page.getByText("Storefront checkout", { exact: true }).click();
  const cards = page.locator(".entity");
  await expect(cards).toHaveCount(5);
  await expect(page.getByLabel("Generation seed")).toHaveValue("4812");
  const id = cards.nth(0).locator("code").first();
  await expect(id).toHaveText(/^[0-9a-f]{8}$/, { timeout: 20000 });
  await expect(cards.nth(1).locator("code").nth(1)).toHaveText(
    (await id.innerText()).trim(),
  );
  await page.getByRole("button", { name: "Types", exact: true }).click();
  await expect(id).toHaveText("UUID");
  await page.getByRole("button", { name: "Rules", exact: true }).click();
  await expect(id).toContainText("PK");
  await page.getByRole("button", { name: "Data", exact: true }).click();
  await page.locator(".dataNav").getByText("orders").click();
  const row = page.locator(".recordScroll tbody tr").first();
  const fk = await row.locator("td").nth(2).innerText({ timeout: 20000 });
  await row.click();
  await page
    .locator(".trace details")
    .filter({ hasText: "customers" })
    .getByRole("button")
    .first()
    .click();
  await expect(page.locator(".trace")).toContainText(fk);
  await page.getByLabel("Search rows").fill(fk);
  await expect(page.locator(".recordScroll tbody tr")).toHaveCount(1);
  await page.getByRole("button", { name: "Runs", exact: true }).click();
  await expect(page.getByText("Save project to keep runs")).toBeVisible();
});

test("desktop layout matches the reference frame and inspector navigation", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1600, height: 955 });
  await page.goto("/#templates");
  await page.getByText("Storefront checkout", { exact: true }).click();
  await expect(page.getByLabel("Values", { exact: true })).toHaveValue(
    "delivered 71, shipped 12, paid 9, refunded 8",
  );
  await expect(page.locator(".schemaZoomValue")).toHaveText("100%");
  const bounds = async (selector: string) =>
    (await page.locator(selector).first().boundingBox())!;
  const card = await bounds(".entity.selected");
  expect(Math.abs(card.x - 466)).toBeLessThan(6);
  expect(Math.abs(card.y - 220)).toBeLessThan(6);
  expect(Math.abs((await bounds(".inspector")).x - 1244)).toBeLessThan(3);
  const dock = await bounds(".tools");
  expect(Math.abs(dock.x + dock.width / 2 - 622)).toBeLessThan(3);
  await page.getByTitle("Table settings").click();
  await expect(page.locator(".columnList")).toBeVisible();
  await page.getByTitle("Browse all tables").click();
  await expect(page.locator(".overviewRow")).toHaveCount(5);
  expect(Math.abs((await bounds(".tableDrawer")).x - 1244)).toBeLessThan(3);
  await page.getByLabel("orders rows").fill("1000");
  await page.getByTitle("orders", { exact: true }).click();
  await expect(page.getByLabel("Rows", { exact: true })).toHaveValue("1000");
});
