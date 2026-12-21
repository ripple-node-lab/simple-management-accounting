import { expect, test, type Page } from "@playwright/test";

async function signIn(page: Page, email: string): Promise<void> {
  await page.goto("/signin");
  await page.getByLabel("メールアドレス").fill(email);
  await page.getByLabel("パスワード").fill("development-only-password");
  await page.getByRole("button", { name: "開発用アカウントでログイン" }).click();
  await expect(page).toHaveURL("/");
}

const settingsUrl = "/organizations/development-organization/settings/ai";

test.describe("ai settings", () => {
  test("admin can enable and disable AI with scope selection", async ({ page }) => {
    await signIn(page, "admin@example.com");
    await page.goto(settingsUrl);
    await expect(page.getByRole("heading", { name: "AI設定" })).toBeVisible();
    await expect(page.getByText("送信範囲のフィルタリングはサーバー側で強制")).toBeVisible();

    // 有効化してSTANDARDを選択
    await page.getByLabel("AI分析補助を有効にする").check();
    await page.locator('input[name="dataScope"][value="STANDARD"]').check();
    await page.getByRole("button", { name: "保存する" }).click();
    await expect(page.getByText("AI設定を保存しました。")).toBeVisible();
    await expect(page.locator("ul").getByText("有効", { exact: true })).toBeVisible();
    await expect(page.getByText("標準（自由記述を含む）").first()).toBeVisible();

    // 無効に戻す（他テストへ影響させない）
    await page.getByLabel("AI分析補助を有効にする").uncheck();
    await page.locator('input[name="dataScope"][value="MINIMAL"]').check();
    await page.getByRole("button", { name: "保存する" }).click();
    await expect(page.getByText("AI設定を保存しました。")).toBeVisible();
    await expect(page.locator("ul").getByText("無効", { exact: true })).toBeVisible();
  });

  test("viewer sees status but cannot edit", async ({ page }) => {
    await signIn(page, "viewer@example.com");
    await page.goto(settingsUrl);
    await expect(page.getByRole("heading", { name: "AI設定" })).toBeVisible();
    await expect(page.getByRole("button", { name: "保存する" })).toHaveCount(0);
    await expect(page.getByText("設定の変更はADMIN以上の権限が必要です。")).toBeVisible();
  });

  test("dashboard has link to ai settings", async ({ page }) => {
    await signIn(page, "editor@example.com");
    await page.goto("/organizations/development-organization/dashboard");
    await page.getByRole("link", { name: "AI設定" }).click();
    await expect(page).toHaveURL(/\/settings\/ai/);
  });
});
