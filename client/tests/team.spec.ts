import { test, expect, Page } from "@playwright/test";
import { verifyLocal } from "./verify";
async function join(page: Page) {
  const email = "collab-" + crypto.randomUUID() + "@example.com";
  await page.goto("/");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByText("Create an account").click();
  await page.getByLabel("Your name").fill("Member");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(crypto.randomUUID());
  await page
    .getByRole("button", { name: "Create account", exact: true })
    .click();
  await verifyLocal(page);
  await expect(page.getByText("My projects")).toBeVisible({ timeout: 20000 });
  return email;
}
test("share with another verified account, open view-only and apply a Gemini draft", async ({
  page,
  browser,
  baseURL,
}) => {
  test.setTimeout(100000);
  const other = await browser.newPage({ baseURL });
  const email = await join(other);
  await join(page);
  await page.getByText("Create schema").click();
  await page.route("**/api/ai/key", (route) =>
    route.fulfill({ json: { configured: true, model: "mock" } }),
  );
  await page.route("**/api/ai/generate", (route) =>
    route.fulfill({
      json: {
        tables: [
          {
            name: "books",
            id: "books",
            x: 25,
            y: 25,
            count: 5,
            columns: [{ id: "pk", name: "id", kind: "Sequence" }],
          },
        ],
        warnings: [],
      },
    }),
  );
  await page.getByRole("button", { name: "Generate with AI" }).click();
  await page.getByPlaceholder(/A library/).fill("books with an ID");
  await page.getByText("Generate schema", { exact: true }).click();
  await expect(page.locator(".handle b")).toHaveText("users");
  await page.getByText("Apply schema").click();
  await expect(page.locator(".handle b")).toHaveText("books");
  await page.getByRole("button", { name: "Save project", exact: true }).click();
  await page.getByLabel("Project name").fill("Library");
  await page
    .getByRole("dialog")
    .getByText("Save project", { exact: true })
    .last()
    .click();
  await page
    .getByRole("button", { name: "Add Collaborator", exact: true })
    .click();
  await page.getByLabel("Teammate email").fill(email);
  await page.getByText("Invite", { exact: true }).click();
  await expect(page.getByText("Pending invitation")).toBeVisible();
  await other.reload();
  await other.getByText("Accept", { exact: true }).click();
  await other
    .getByRole("button", { name: /Library.*Collaborator \(Viewer\)/ })
    .click();
  await expect(other.getByLabel("Table name")).toBeDisabled();
  await expect(
    other.getByText("Add Collaborator", { exact: true }),
  ).toHaveCount(0);
  await other.getByText("Generate data").click();
  await expect(other.locator("tbody tr")).toHaveCount(5);
  await other.getByTitle("Close preview").click();
  await other.getByTitle("Back", { exact: true }).click();
  await page.getByLabel("Role for " + email).selectOption("editor");
  await expect(page.getByLabel("Role for " + email)).toHaveValue("editor");
  await page.getByTitle("Close collaborators").click();
  await page.getByTitle("Back", { exact: true }).click();
  await other.reload();
  await other
    .locator(".projectRow")
    .getByText("Library", { exact: true })
    .click();
  await expect(
    other.getByText("Collaborator (Editor)", { exact: true }),
  ).toBeVisible();
  await other.getByLabel("Table name").fill("titles");
  await other.getByRole("button", { name: "Save", exact: true }).click();
  await expect(other.getByText("✓ Saved", { exact: true })).toBeVisible();
  await other.reload();
  await expect(other.getByLabel("Table name")).toHaveValue("titles");
  await expect(
    other.getByText("Collaborator (Editor)", { exact: true }),
  ).toBeVisible();
  await other.getByTitle("Back", { exact: true }).click();
  await expect(
    other.locator(".entry").filter({ hasText: "Library" }),
  ).toHaveCount(1);
  await expect(other.getByText(/Collaborator \(Editor\)/)).toBeVisible();
  await expect(
    other.getByText("Add Collaborator", { exact: true }),
  ).toHaveCount(0);
  await other.getByRole("button", { name: "Owned", exact: true }).click();
  await expect(other.locator(".projectRow")).toHaveCount(0);
  await other.getByRole("button", { name: "Shared", exact: true }).click();
  await expect(other.locator(".projectRow")).toHaveCount(1);
  await page
    .locator(".projectRow")
    .getByText("Library", { exact: true })
    .click();
  await expect(page.getByLabel("Table name")).toHaveValue("titles");
  await expect(page.getByText("Owner", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Add Collaborator", exact: true }),
  ).toBeVisible();
  await other.close();
});
