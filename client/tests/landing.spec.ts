import { expect, test } from "@playwright/test";

test("scroll reveal shows live tables and opens the same seed in the editor", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByText("Scroll to explore").click();
  const preview = page.locator(".ff-reveal");
  await expect(preview).not.toHaveAttribute("inert", "");
  await expect(preview.locator("tbody tr")).toHaveCount(5, { timeout: 20000 });
  await preview.getByRole("button", { name: /^orders/ }).click();
  await expect(preview.locator("th").nth(1)).toHaveText("customer_id");
  await preview.getByText("Seed 42").click();
  await expect(preview.getByText("Seed 43")).toBeVisible();
  await preview.getByText("Open editor").click();
  await expect(page.getByLabel("Generation seed")).toHaveValue("43");
});

test("phone navigation and FAQ work with reduced motion", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await page.getByLabel("Navigation", { exact: true }).click();
  await page.locator(".ff-pop").getByText("FAQ").click();
  await page.getByText("Can I use my existing schema?").click();
  await expect(page.locator("details[open] p")).toBeVisible();
  await page.getByText("Back to top").click();
  await expect(page.getByText("Try playground")).toBeInViewport();
  expect(
    await page.evaluate(() => document.body.scrollWidth),
  ).toBeLessThanOrEqual(375);
});

test("native wheel scrolling reveals the preview and restores the hero", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");
  const message = page.locator(".ff-message");
  const preview = page.locator(".ff-reveal");
  await expect(preview).toHaveAttribute("inert", "");
  await page.mouse.move(40, 400);
  await page.mouse.wheel(0, 1100);
  await expect(message).toHaveAttribute("inert", "");
  await expect(preview).not.toHaveAttribute("inert", "");
  await page.mouse.wheel(0, 600);
  await expect(page.locator("#workflow h2")).toBeInViewport();
  await page.mouse.wheel(0, -2000);
  await expect(message).not.toHaveAttribute("inert", "");
  await expect(preview).toHaveAttribute("inert", "");
  await expect(page.getByText("Try playground")).toBeInViewport();

  await page.setViewportSize({ width: 844, height: 390 });
  await expect(preview).not.toHaveAttribute("inert", "");
  await expect(message).not.toHaveAttribute("inert", "");
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(preview).toHaveAttribute("inert", "");
});

test("hero tracks partial scroll, reverses and respects motion changes", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1350, height: 850 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");
  const track = page.locator(".ff-track");
  const preview = page.locator(".ff-reveal");
  const opacity = () =>
    preview.evaluate((el) => Number(getComputedStyle(el).opacity));
  const scroll = (fraction: number) =>
    track.evaluate((el, p) => {
      const range = el.clientHeight - el.firstElementChild!.clientHeight;
      window.scrollTo({ top: range * p, behavior: "instant" });
    }, fraction);

  await scroll(0.585);
  await expect.poll(opacity).toBeCloseTo(0.5, 1);
  await expect(preview).not.toHaveAttribute("inert", "");
  const supported = await page.evaluate(
    () =>
      CSS.supports("view-timeline-name: --launch") &&
      CSS.supports("animation-timeline: --launch") &&
      CSS.supports("animation-range: contain 0% contain 100%"),
  );
  if (supported) {
    // Animation progress must not trigger inherited CSS rewrites on every frame.
    await expect(track).not.toHaveAttribute("style", /--(rise|fly|fade)/);
  }

  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(preview).toHaveCSS("transform", "none");
  await expect.poll(opacity).toBeCloseTo(0.5, 1);
  await scroll(1);
  await expect.poll(opacity).toBe(1);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await scroll(0);
  await expect.poll(opacity).toBe(0);
  await expect(preview).toHaveAttribute("inert", "");
  await expect(page.locator(".ff-message")).toHaveCSS("opacity", "1");
});
