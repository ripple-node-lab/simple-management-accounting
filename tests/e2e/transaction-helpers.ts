import { expect, type Page } from "@playwright/test";

export async function openTransactionEdit(page: Page, description: string): Promise<void> {
  const row = page.getByRole("row").filter({ hasText: description }).first();
  await expect(row).toBeVisible();
  await row.getByRole("link", { name: "訂正・削除" }).click();
  await expect(page).toHaveURL(/\/edit$/);
}
