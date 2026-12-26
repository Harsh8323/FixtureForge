import { test, expect } from "@playwright/test";
test("paste a Prisma model and generate records", async ({ page }) => {
  await page.goto("/");
  await page.getByText("Try playground").click();
  await page
    .getByTitle("More actions")
    .filter({ visible: true })
    .first()
    .click();
  await page.getByRole("button", { name: "Import SQL / Prisma" }).click();
  await page
    .getByLabel("SQL schema")
    .fill("model Customer {\n id Int @id\n email String @unique\n}");
  await page.getByText("Review schema").click();
  await page.getByText("Import 1 table").click();
  await page.getByText("Generate data").click();
  await expect(page.locator("tbody tr")).toHaveCount(20);
});
test("import and export the full attached schema", async ({ page }) => {
  test.skip(!process.env.FIXTURE_SCHEMA);
  test.setTimeout(120000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await page.getByText("Try playground").click();
  await page
    .getByTitle("More actions")
    .filter({ visible: true })
    .first()
    .click();
  await page.getByRole("button", { name: "Import SQL / Prisma" }).click();
  await page
    .getByLabel("Schema file")
    .setInputFiles(process.env.FIXTURE_SCHEMA!);
  await page.getByText("Review schema").click();
  await expect(page.getByText("100 models · 46 enums · 2 views")).toBeVisible({
    timeout: 15000,
  });
  await page.getByText("Import 102 tables").click();
  await expect(page.locator(".entity")).toHaveCount(102);
  await page.getByLabel("Find table").fill("EventType");
  await page.getByTitle("EventType", { exact: true }).click();
  await expect(page.locator(".wires path[stroke-dasharray]")).toHaveCount(2);
  const relation = page
    .locator(".relations button")
    .filter({ hasText: "users.eventTypes" });
  await relation.hover();
  await expect(page.locator(".wires.foreground path")).toHaveCount(1);
  await relation.click();
  await expect(page.getByLabel("Table name")).toHaveValue("users");
  await page.getByText("Generate data").click();
  await page.getByLabel("Preview table").selectOption("EventType");
  await expect(page.locator("th")).toHaveCount(85);
  await expect(page.locator("tbody tr")).toHaveCount(10);
  const pending = page.waitForEvent("download");
  await page.getByRole("button", { name: "SQL", exact: true }).click();
  expect(await (await pending).failure()).toBeNull();
  expect(errors).toEqual([]);
});
