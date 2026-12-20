import { expect, test, type Page } from "@playwright/test";

async function signIn(page: Page, email: string): Promise<void> {
  await page.goto("/signin");
  await page.getByLabel("メールアドレス").fill(email);
  await page.getByLabel("パスワード").fill("development-only-password");
  await page.getByRole("button", { name: "開発用アカウントでログイン" }).click();
  await expect(page).toHaveURL("/");
}

function uniqueName(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

test.describe("forecast scenarios", () => {
  test("editor creates a scenario and sees forecast separated from actuals", async ({ page }) => {
    const scenarioName = uniqueName("E2Eシナリオ");
    await signIn(page, "editor@example.com");
    await page.goto("/organizations/development-organization/forecasts");
    await expect(page.getByRole("heading", { name: /予測シナリオ/ })).toBeVisible();
    await expect(page.getByText("確定値ではありません")).toBeVisible();

    await page.getByLabel("シナリオ名").fill(scenarioName);
    await page.getByLabel("予測方法").selectOption("MONTHLY_AVERAGE");
    await page.getByLabel("平均の対象月数（月次平均の場合）").fill("3");
    await page.getByLabel("前提メモ（任意）").fill("E2Eテスト前提");
    await page.getByRole("button", { name: "作成する" }).click();
    await expect(page.getByText("シナリオを登録しました。")).toBeVisible();

    await page
      .getByRole("row")
      .filter({ hasText: scenarioName })
      .getByRole("link", { name: "予測を表示" })
      .click();
    await expect(page).toHaveURL(/\/forecasts\/[^/?]+$/);
    await expect(page.getByText("予測は推定値です")).toBeVisible();

    // 確定バッジと予測バッジが視覚的に区別されている
    await expect(page.getByText("確定", { exact: true }).first()).toBeVisible();
    await expect(page.getByText("予測", { exact: true }).first()).toBeVisible();
    // 前提メモが見える
    await expect(page.getByText(/E2Eテスト前提/)).toBeVisible();
  });

  test("validates scenario input", async ({ page }) => {
    await signIn(page, "editor@example.com");
    await page.goto("/organizations/development-organization/forecasts");
    await page.getByLabel("シナリオ名").fill(uniqueName("検証"));
    await page.getByLabel("予測方法").selectOption("MONTHLY_AVERAGE");
    await page.getByLabel("平均の対象月数（月次平均の場合）").fill("99");
    await page.getByRole("button", { name: "作成する" }).click();
    await expect(page.getByText(/1〜24の整数/)).toBeVisible();
  });
});
