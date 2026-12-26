import { test, expect } from "@playwright/test";
test("guest editor, preview, full exports and persisted project history", async ({
  page,
}) => {
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await page.getByText("Try playground").click();
  await expect(page.locator(".entity")).toHaveCount(4);
  await expect(page.locator(".inspector select").first()).toHaveValue(
    "Full name",
  );
  await page
    .getByTitle("More actions")
    .filter({ visible: true })
    .first()
    .click();
  await button("Preview").click();
  await expect(page.locator("tbody tr")).toHaveCount(20);
  await button("Close preview").click();
  await page
    .locator(".entity")
    .first()
    .getByRole("button", { name: "Add column" })
    .click();
  await page.getByLabel("Column name").fill("country");
  await page.locator(".inspector select").first().selectOption("Country");
  await page.getByLabel("Rows", { exact: true }).fill("30");
  await button("Generate data").click();
  await expect(page.locator("th").last()).toHaveText("country");
  await button("Next page").click();
  await expect(page.locator("tbody tr")).toHaveCount(10);
  for (const name of ["JSON", "SQL", "customers · CSV"]) {
    const download = page.waitForEvent("download");
    await button(name).click();
    const file = await download;
    expect(await file.failure()).toBeNull();
    const text = await (await file.createReadStream()).toArray();
    expect(Buffer.concat(text).toString()).toContain("country");
  }
  await button("Close preview").click();
  await button("Sign in to save").click();
  await button("Create an account").click();
  await page.getByLabel("Your name").fill("Browser Test");
  await page
    .getByLabel("Email", { exact: true })
    .fill("browser-" + Date.now() + "@example.com");
  await page.getByLabel("Password", { exact: true }).fill(crypto.randomUUID());
  await button("Create account").click();
  await (await import("./verify")).verifyLocal(page);
  await button("Save project").last().click();
  await expect(page.getByText("✓ Saved")).toBeVisible();
  await page.getByLabel("Rows", { exact: true }).fill("33");
  await expect(page.getByText("✓ Saved")).toBeVisible();
  await button("Generate data").click();
  await button("Close preview").click();
  await button("Runs").click();
  await expect(page.locator(".runView tbody")).toContainText("843");
  const pastDownload = page.waitForEvent("download");
  await page.locator(".runView").getByRole("button", { name: "SQL" }).click();
  expect(await (await pastDownload).failure()).toBeNull();
  await button("Back").click();
  await expect(page.locator(".entry")).toHaveCount(1);
  await page.locator(".links button").last().click();
  await expect(page.locator(".entry")).toContainText("843 rows");
  await page.getByText("Open copy").click();
  await expect(page.getByLabel("Rows", { exact: true })).toHaveValue("33");
  await button("Back").click();
  await page
    .getByLabel("Project actions")
    .filter({ visible: true })
    .first()
    .click();
  await button("Delete").click();
  await button("Delete permanently").click();
  await expect(page.locator(".entry")).toHaveCount(0);
  await button("Sign out").click();
  await expect(button("Sign in")).toBeVisible();
  expect(errors).toEqual([]);
});
test("mobile guest templates and schema validation", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  expect(
    await page.evaluate(() => document.body.scrollWidth),
  ).toBeLessThanOrEqual(390);
  await page.getByText("Try playground").click();
  await page.getByText("Settings", { exact: true }).click();
  await page.getByLabel("Rows", { exact: true }).fill("10001");
  await page.getByText("Generate data").click();
  await expect(page.locator(".toast")).toBeVisible();
  await page.getByLabel("Rows", { exact: true }).fill("25");
  await page.getByTitle("Close settings").click();
  await page.getByText("Generate data").click();
  await expect(page.getByText("Dataset generated")).toBeVisible();
});
