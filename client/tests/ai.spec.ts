import { test, expect } from "@playwright/test";

test("AI connection recovery, prompt validation, cancellation and retry", async ({
  page,
}) => {
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ json: { name: "Test", email: "test@example.com" } }),
  );
  let checks = 0;
  await page.route("**/api/ai/key", (route) =>
    ++checks === 1
      ? route.fulfill({ status: 502, json: { error: "Service unavailable" } })
      : route.fulfill({
          json: { configured: true, managed: true, model: "mock" },
        }),
  );
  let calls = 0;
  await page.route("**/api/ai/generate", async (route) => {
    if (++calls === 1) return;
    if (calls === 2)
      return route.fulfill({
        status: 429,
        json: { error: "Gemini quota reached." },
      });
    return route.fulfill({
      json: {
        tables: [
          {
            name: "books",
            id: "books",
            x: 20,
            y: 20,
            count: 5,
            columns: [{ id: "pk", name: "id", kind: "Sequence" }],
          },
        ],
        warnings: [],
      },
    });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Dashboard" }).waitFor();
  await page.getByText("New project").click();
  await page.getByRole("button", { name: "Generate with AI" }).click();
  await page.getByText("Retry connection").click();
  const prompt = page.getByPlaceholder(/A library/);
  const submit = page.getByRole("button", {
    name: "Generate schema",
    exact: true,
  });
  await prompt.fill("books");
  await expect(submit).toBeDisabled();
  await expect(page.getByText(/at least 8 characters/)).toBeVisible();
  await prompt.fill("A list of books");
  const pending = page.waitForRequest("**/api/ai/generate");
  await submit.click();
  await pending;
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.getByText(/Request cancelled/)).toBeVisible();
  await expect(prompt).toHaveValue("A list of books");
  await submit.click();
  await expect(page.getByText(/Gemini quota reached/)).toBeVisible();
  await submit.click();
  await expect(page.locator(".dialog .entry")).toContainText("5 rows");
  await page.getByText("Apply schema").click();
  await expect(page.getByLabel("Rows", { exact: true })).toHaveValue("5");
  await expect(page.locator(".handle b")).toHaveText("books");
});
