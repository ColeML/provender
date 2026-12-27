import { expect, test } from "@playwright/test";

/** Far from today, so no other test reads the week and `/shop` never opens on it. */
const FAR_WEEK = "2031-W12";

test("keeps an item added to a week that is not planned, and deletes it", async ({ page }) => {
  const name = `paprika ${Date.now()}`;

  await page.goto(`/shop?week=${FAR_WEEK}`);
  await page.getByRole("button", { name: "+ Add item" }).click();
  await page.getByLabel("Item", { exact: true }).fill(name);
  await page.getByLabel("Item", { exact: true }).press("Enter");
  await expect(page.getByRole("checkbox", { name })).toBeVisible();

  await page.reload();
  await page.getByRole("checkbox", { name }).click();
  await expect(page.getByRole("checkbox", { name })).toBeChecked();

  await page.getByRole("button", { name: new RegExp(`(delete|remove) ${name}`, "i") }).click();
  await expect(page.getByRole("checkbox", { name })).toBeHidden();
});
