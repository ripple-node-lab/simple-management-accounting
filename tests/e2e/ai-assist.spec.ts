import { expect, test, type Page } from "@playwright/test";

async function signIn(page: Page, email: string): Promise<void> {
  await page.goto("/signin");
  await page.getByLabel("メールアドレス").fill(email);
  await page.getByLabel("パスワード").fill("development-only-password");
  await page.getByRole("button", { name: "開発用アカウントでログイン" }).click();
  await expect(page).toHaveURL("/");
}

// AI補助ボタンの表示制御: 無効時・キー未設定時は表示しない（E2E環境にAPIキーは存在しない前提）
test.describe("AI分析補助の表示制御", () => {
  test("AI無効の既定ではダッシュボードと明細登録に補助ボタンが出ない", async ({ page }) => {
    await signIn(page, "editor@example.com");
    await page.goto("/organizations/development-organization/dashboard");
    await expect(page.getByText("変動の説明をAIに求める")).toHaveCount(0);
    await expect(page.getByText("異常値の指摘をAIに求める")).toHaveCount(0);

    await page.goto("/organizations/development-organization/transactions");
    await expect(page.getByText("AIに分類候補を提案してもらう")).toHaveCount(0);
  });

  test("AIを有効化してもAPIキー未設定なら補助ボタンは出ず、無効化に戻せる", async ({ page }) => {
    await signIn(page, "admin@example.com");
    await page.goto("/organizations/development-organization/settings/ai");
    await page.getByLabel("AI分析補助を有効にする").check();
    await page.getByRole("button", { name: "保存する" }).click();
    await expect(page.getByText("AI設定を保存しました。")).toBeVisible();

    await page.goto("/organizations/development-organization/dashboard");
    await expect(page.getByText("変動の説明をAIに求める")).toHaveCount(0);

    // 後片付け: 既定の無効に戻す
    await page.goto("/organizations/development-organization/settings/ai");
    await page.getByLabel("AI分析補助を有効にする").uncheck();
    await page.getByRole("button", { name: "保存する" }).click();
    await expect(page.getByText("AI設定を保存しました。")).toBeVisible();
  });
});
