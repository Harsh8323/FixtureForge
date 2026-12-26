import { test, expect } from "@playwright/test";
test("paste SQL, undo, redo, configure weights and computed amounts", async ({
  page,
}) => {
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await page.goto("/");
  await page.getByText("Try playground").click();
  await page
    .getByTitle("More actions")
    .filter({ visible: true })
    .first()
    .click();
  await button("Import SQL / Prisma").click();
  await page
    .getByLabel("SQL schema")
    .fill(
      "CREATE TABLE items (id INT PRIMARY KEY, price INT NOT NULL, qty INT NOT NULL, status ENUM('paid','void') NOT NULL);",
    );
  await button("Review schema").click();
  await button("Import 1 table").click();
  await expect(page.locator(".entity")).toHaveCount(1);
  await button("Undo").click();
  await expect(page.locator(".entity")).toHaveCount(4);
  await page.keyboard.press("Control+Shift+z");
  await expect(page.locator(".entity")).toHaveCount(1);
  await page.locator(".entity").getByText("status", { exact: true }).click();
  await page.getByLabel("Values", { exact: true }).fill("paid 100, void 0");
  await page.getByRole("button", { name: "Add column" }).click();
  await page.getByLabel("Column name").fill("total");
  await page.locator(".inspector select").first().selectOption("Computed");
  await page.getByLabel("Left column").selectOption({ label: "price" });
  await page.getByLabel("Right column").selectOption({ label: "qty" });
  await page.getByLabel("Operation").selectOption("*");
  await button("Generate data").click();
  await expect(page.locator("tbody tr")).toHaveCount(20);
  for (const row of await page.locator("tbody tr").all()) {
    const cells = await row.locator("td").allTextContents();
    expect(cells[3]).toBe("paid");
    expect(+cells[4]).toBe(+cells[1] * +cells[2]);
  }
});
test("issue, use and revoke a key for a saved project", async ({
  page,
  request,
}) => {
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await page.goto("/");
  await page.getByText("Try playground").click();
  await button("Sign in to save").click();
  await button("Create an account").click();
  await page.getByLabel("Your name").fill("Browser Test");
  await page
    .getByLabel("Email", { exact: true })
    .fill("keys-" + Date.now() + "@example.com");
  await page.getByLabel("Password", { exact: true }).fill(crypto.randomUUID());
  await button("Create account").click();
  await (await import("./verify")).verifyLocal(page);
  await button("Save project").last().click();
  await expect(page.getByText("✓ Saved")).toBeVisible();
  await page
    .getByTitle("More actions")
    .filter({ visible: true })
    .first()
    .click();
  await button("API keys").click();
  await page.getByLabel("Key name").fill("local");
  await button("Create key").click();
  const key = await page.getByLabel("New API key").inputValue();
  const generate = () =>
    request.post("/api/v1/generate", {
      data: { seed: 42 },
      headers: { Authorization: "Bearer " + key },
    });
  expect((await generate()).status()).toBe(200);
  await button("Done").click();
  page.on("dialog", (dialog) => dialog.accept());
  await button("Revoke").click();
  await expect(button("Revoke")).toHaveCount(0);
  expect((await generate()).status()).toBe(401);
  await page.getByTitle("Close keys").click();
  await button("Back").click();
  await page
    .getByLabel("Project actions")
    .filter({ visible: true })
    .first()
    .click();
  await button("Delete").click();
  await button("Delete permanently").click();
  await expect(page.locator(".entry")).toHaveCount(0);
});
