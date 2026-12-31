import { expect, test } from "@playwright/test";

test("resize the storefront editor without losing the selection or covering controls", async ({
  page,
}) => {
  await page.goto("/#templates");
  await page.getByText("Storefront checkout", { exact: true }).click();
  await page.getByLabel("Generation seed").fill("2147483647");
  const dock = page.locator(".tools");
  for (const [width, height] of [
    [320, 568],
    [360, 800],
    [390, 844],
    [430, 932],
    [568, 320],
    [768, 1024],
    [844, 390],
    [1024, 768],
    [1280, 800],
    [1366, 768],
    [1440, 900],
    [1920, 1080],
  ]) {
    await page.setViewportSize({ width, height });
    await expect
      .poll(
        () =>
          page.evaluate(() => {
            const rect = (selector: string) =>
              document.querySelector(selector)!.getBoundingClientRect();
            const tabs = rect(".studioTabs"),
              seed = rect(".seedControl"),
              card = rect(".entity.selected"),
              canvas = rect(".canvas");
            const buttons = [
              ...document.querySelectorAll<HTMLElement>(
                ".toolbar button,.tools button",
              ),
            ].filter((e) => e.offsetWidth);
            return {
              width: document.documentElement.scrollWidth <= innerWidth,
              separated: tabs.right <= seed.left || seed.right <= tabs.left,
              buttons: buttons.every(
                (e) =>
                  e.scrollWidth <= e.clientWidth + 1 &&
                  e.getBoundingClientRect().left >= 0 &&
                  e.getBoundingClientRect().right <= innerWidth,
              ),
              visible:
                card.left >= canvas.left - 1 &&
                card.right <= canvas.right + 1 &&
                card.top >= canvas.top - 1 &&
                card.bottom <= rect(".tools").top + 1,
              readable: card.width >= 220,
            };
          }),
        { message: width + "x" + height },
      )
      .toEqual({
        width: true,
        separated: true,
        buttons: true,
        visible: true,
        readable: true,
      });
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await dock.getByTitle("Canvas options").click();
  await dock.getByRole("button", { name: "Types" }).click();
  await expect(dock.getByRole("button", { name: "Types" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await dock.getByTitle("Canvas options").click();
  await dock.getByTitle("Fit schema").click();
  await expect(page.locator(".schemaZoomValue")).toHaveText(/^[23]\d%$/);
  await page.setViewportSize({ width: 1600, height: 955 });
  await expect(page.locator(".schemaZoomValue")).toHaveText("100%");
});
