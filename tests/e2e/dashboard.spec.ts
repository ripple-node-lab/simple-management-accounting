import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { openTransactionEdit } from "./transaction-helpers";

async function signIn(page: Page, email: string): Promise<void> {
  await page.goto("/signin");
  await page.getByLabel("メールアドレス").fill(email);
  await page.getByLabel("パスワード").fill("development-only-password");
  await page.getByRole("button", { name: "開発用アカウントでログイン" }).click();
  await expect(page).toHaveURL("/");
}

async function deleteTransactionByDescription(page: Page, description: string): Promise<void> {
  await page.goto(
    `/organizations/development-organization/transactions?q=${encodeURIComponent(description)}`,
  );
  await openTransactionEdit(page, description);
  page.once("dialog", (dialog) => void dialog.accept());
  await page.getByRole("button", { name: "削除する" }).click();
  await expect(page.getByText("明細を削除しました。")).toBeVisible();
}

test.describe("dashboard and export", () => {
  test("viewer can open the dashboard and drill down from a category", async ({ page }) => {
    await signIn(page, "viewer@example.com");
    await page.goto("/organizations/development-organization/dashboard?month=2026-12");

    await expect(
      page.getByRole("heading", { name: "開発株式会社 のダッシュボード" }),
    ).toBeVisible();
    await expect(page.getByText("会計上の利益ではありません。")).toBeVisible();
    await expect(page.getByRole("heading", { name: "前月比・前年同月比" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "対象月の分類別集計" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "12か月推移" })).toBeVisible();
    await expect(page.getByText("未分類", { exact: true }).first()).toBeVisible();

    const categorySection = page
      .locator("section")
      .filter({ has: page.getByRole("heading", { name: "対象月の分類別集計" }) });
    const salesRow = categorySection.getByRole("row", { name: /売上/ });
    await expect(salesRow).toContainText("収入");
    await salesRow.getByRole("link", { name: "明細" }).click();

    await expect(page).toHaveURL(/\/transactions\?/);
    await expect(page).toHaveURL(/type=INCOME/);
    await expect(page).toHaveURL(/categoryId=seed-category-sales/);
    await expect(page).toHaveURL(/from=2026-12-01/);
    await expect(page).toHaveURL(/to=2026-12-31/);
    await expect(page.getByText("12月分サービス売上")).toBeVisible();
  });

  test("missing months are shown as unavailable rather than zero results", async ({ page }) => {
    await signIn(page, "viewer@example.com");
    await page.goto("/organizations/development-organization/dashboard?month=2024-01");

    await expect(page.getByText("対象月の明細はまだありません。")).toBeVisible();
    await expect(page.getByText("データなし").first()).toBeVisible();
    await expect(page.getByText("比較不能").first()).toBeVisible();
  });

  test("viewer can export only the visible filtered transactions", async ({ page }) => {
    await signIn(page, "viewer@example.com");
    await page.goto(
      `/organizations/development-organization/transactions?q=${encodeURIComponent("12月分サービス売上")}`,
    );
    await expect(page.getByText("12月分サービス売上")).toBeVisible();
    await expect(page.getByText("営業訪問の交通費")).not.toBeVisible();

    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("link", { name: "表示条件でCSVエクスポート" }).click();
    const download = await downloadPromise;
    const path = await download.path();
    const csv = await readFile(path!, "utf8");

    expect(csv).toContain("12月分サービス売上");
    expect(csv).toContain("300000");
    expect(csv).not.toContain("営業訪問の交通費");
    expect(csv).not.toContain("12500");
  });

  test("export rejects unauthenticated access", async ({ page }) => {
    const response = await page.request.get(
      "/organizations/development-organization/transactions/export",
    );

    expect(response.status()).toBe(401);
  });

  test("transaction date filters and CSV export use the same visible rows", async ({ page }) => {
    const stem = `E2E出力${Date.now()}`;
    await signIn(page, "editor@example.com");
    await page.goto("/organizations/development-organization/transactions");

    await page.locator('input[name="occurredOn"]').first().fill("2026-12-01");
    await page.locator('select[name="type"]').first().selectOption("EXPENSE");
    await page.locator('input[name="amount"]').first().fill("3210.25");
    await page.locator('input[name="description"]').first().fill(`${stem}-対象`);
    await page.getByRole("button", { name: "登録する" }).click();
    await expect(page.getByText("明細を登録しました。")).toBeVisible();

    await page.locator('input[name="occurredOn"]').first().fill("2026-11-30");
    await page.locator('select[name="type"]').first().selectOption("EXPENSE");
    await page.locator('input[name="amount"]').first().fill("9999");
    await page.locator('input[name="description"]').first().fill(`${stem}-範囲外`);
    await page.getByRole("button", { name: "登録する" }).click();
    await expect(page.getByText("明細を登録しました。")).toBeVisible();

    await page.goto(
      `/organizations/development-organization/transactions?q=${encodeURIComponent(stem)}&from=2026-12-01&to=2026-12-31`,
    );
    await expect(page.getByText(`${stem}-対象`)).toBeVisible();
    await expect(page.getByText(`${stem}-範囲外`)).not.toBeVisible();
    await expect(page.getByLabel("開始日")).toHaveValue("2026-12-01");
    await expect(page.getByLabel("終了日")).toHaveValue("2026-12-31");

    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("link", { name: "表示条件でCSVエクスポート" }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toContain("transactions");
    const path = await download.path();
    expect(path).toBeTruthy();
    const csv = await readFile(path!, "utf8");

    expect(csv).toContain(
      "日付,収支区分,金額,通貨,分類,部門,プロジェクト,摘要,明細ID,取込バッチID",
    );
    expect(csv).toContain(`${stem}-対象`);
    expect(csv).toContain("3210.25");
    expect(csv).not.toContain(`${stem}-範囲外`);
    expect(csv).not.toContain("9999");

    await deleteTransactionByDescription(page, `${stem}-対象`);
    await deleteTransactionByDescription(page, `${stem}-範囲外`);
  });
});
