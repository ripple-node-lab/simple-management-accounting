import { expect, test } from "@playwright/test";

test.describe("foundation smoke", () => {
  test("shows the product foundation page", async ({ page }) => {
    await page.goto("/");

    await expect(page).toHaveTitle("簡易管理会計");
    await expect(page.getByRole("heading", { name: "簡易管理会計プラットフォーム" })).toBeVisible();
    await expect(page.getByText("入出金ベースの収支記録")).toBeVisible();
    await expect(page.getByText("組織分離と監査イベント")).toBeVisible();
  });
});
