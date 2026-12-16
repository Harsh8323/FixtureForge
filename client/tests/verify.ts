import { Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import path from "node:path";
export async function verifyLocal(page: Page) {
  const message = await page.locator(".mailbox code").innerText();
  if (!/^server\/\.mailbox\/[a-z0-9]+\.txt$/.test(message))
    throw Error("Expected local test mailbox");
  const code = await readFile(path.resolve("..", message), "utf8");
  await page.getByLabel("Verification code").fill(code);
  await page.getByRole("button", { name: "Verify email" }).click();
}
