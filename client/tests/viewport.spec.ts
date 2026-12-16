import { expect, test, type Page } from "@playwright/test";

async function openPlayground(page: Page) {
  // These gesture tests need only the guest UI; never connect to a database.
  await page.route("**/api/auth/me", (route) => route.fulfill({ json: null }));
  await page.route("**/api/types", (route) => route.fulfill({ json: {} }));
  await page.goto("/");
  await page.getByRole("button", { name: "Try playground" }).click();
  await expect(page.locator(".entity")).toHaveCount(4);
  const canvas = page.getByRole("region", { name: "Schema canvas" });
  const zoom = page.locator(".schemaZoomValue");
  const scale = () => zoom.textContent().then((text) => parseInt(text!, 10));
  return { canvas, scale, zoom };
}

test("wheel and trackpad zoom stay anchored to the schema under the pointer", async ({
  page,
}) => {
  const { canvas, scale, zoom } = await openPlayground(page);
  const starting = await scale();
  const card = page.locator(".entity .handle").first();
  const point = (await card.boundingBox())!;
  const x = point.x + point.width / 2;
  const y = point.y + point.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.wheel(0, -110);
  await expect.poll(scale).toBeGreaterThan(starting);
  const after = (await card.boundingBox())!;
  expect(Math.abs(after.x + after.width / 2 - x)).toBeLessThan(2);
  expect(Math.abs(after.y + after.height / 2 - y)).toBeLessThan(2);

  const enlarged = await scale();
  await page.keyboard.down("Control");
  await page.mouse.wheel(0, 25);
  await expect.poll(scale).toBeLessThan(enlarged);
  await page.keyboard.up("Control");
  const pinch = await scale();
  const lastLeft = await canvas.evaluate((element) => element.scrollLeft);
  await page.mouse.wheel(70, 0);
  await expect
    .poll(() => canvas.evaluate((element) => element.scrollLeft))
    .toBeGreaterThan(lastLeft);
  expect(await scale()).toBe(pinch);

  await page.getByRole("button", { name: "Zoom in", exact: true }).click();
  await expect.poll(scale).toBeGreaterThan(pinch);
  await page.getByRole("button", { name: "Fit schema", exact: true }).click();
  await expect(zoom).toHaveText(starting + "%");
});

test("mouse can pan the canvas and undo a table drag in one step", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 820 });
  const { canvas } = await openPlayground(page);
  const card = page.locator(".entity").first();
  const handle = card.locator(".handle");
  const initial = await card.evaluate((element) => [
    (element as HTMLElement).style.left,
    (element as HTMLElement).style.top,
  ]);
  const head = (await handle.boundingBox())!;
  await page.mouse.move(head.x + 25, head.y + 12);
  await page.mouse.down();
  await page.mouse.move(head.x + 105, head.y + 54, { steps: 6 });
  await page.mouse.up();
  await expect
    .poll(() => card.evaluate((element) => (element as HTMLElement).style.left))
    .not.toBe(initial[0]);
  await page.keyboard.press("Control+z");
  expect(
    await card.evaluate((element) => [
      (element as HTMLElement).style.left,
      (element as HTMLElement).style.top,
    ]),
  ).toEqual(initial);

  const area = (await canvas.boundingBox())!;
  const point = { x: area.x + area.width - 24, y: area.y + area.height - 24 };
  // Use a known blank part of the scrollable surface.
  await canvas.evaluate((element) => element.scrollTo(500, 500));
  const before = await canvas.evaluate((element) => element.scrollTop);
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  await page.mouse.move(point.x - 70, point.y - 70, { steps: 6 });
  await page.mouse.up();
  await expect
    .poll(() => canvas.evaluate((element) => element.scrollTop))
    .toBeGreaterThan(before);
});

test.describe("touch canvas", () => {
  test.use({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 390, height: 844 },
  });

  test("two fingers pinch over a generated schema card without zooming the page", async ({
    page,
    context,
  }) => {
    const { scale } = await openPlayground(page);
    const card = page.locator(".entity .handle").first();
    const handle = (await card.boundingBox())!;
    const x = handle.x + handle.width / 2;
    const y = handle.y + handle.height / 2;
    const initial = await scale();
    const viewportScale = () =>
      page.evaluate(() => window.visualViewport?.scale);
    const pageScale = await viewportScale();
    const session = await context.newCDPSession(page);
    const touch = (id: number, px: number, py: number) => ({
      id,
      x: px,
      y: py,
    });
    await session.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [touch(1, x - 10, y), touch(2, x + 15, y + 5)],
    });
    for (const spread of [4, 9, 15, 22]) {
      await session.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [
          touch(1, x - 10 - spread, y),
          touch(2, x + 15 + spread, y + 5),
        ],
      });
    }
    await session.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    await expect.poll(scale).toBeGreaterThan(initial);
    expect(await viewportScale()).toBe(pageScale);
    const target = page
      .locator(".entity")
      .first()
      .getByRole("button", { name: /full_name/ });
    await target.tap();
    await expect(page.getByLabel("Column name")).toHaveValue("full_name");
  });
});
