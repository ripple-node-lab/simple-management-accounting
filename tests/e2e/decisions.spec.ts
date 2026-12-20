import { expect, test, type Page } from "@playwright/test";

async function signIn(page: Page, email: string): Promise<void> {
  await page.goto("/signin");
  await page.getByLabel("メールアドレス").fill(email);
  await page.getByLabel("パスワード").fill("development-only-password");
  await page.getByRole("button", { name: "開発用アカウントでログイン" }).click();
  await expect(page).toHaveURL("/");
}

test.describe("decision records", () => {
  test("editor records a decision visible in the list", async ({ page }) => {
    const runId = `${Date.now().toString(36)}`;
    await signIn(page, "editor@example.com");
    await page.goto("/organizations/development-organization/decisions");

    await page.getByLabel("タイトル").fill(`E2E判断-${runId}`);
    await expect(async () => {
      await page.locator('input[name="decidedOn"]').fill("2026-06-30");
      expect(await page.locator('input[name="decidedOn"]').inputValue()).toBe("2026-06-30");
    }).toPass();
    await page.locator('textarea[name="decision"]').fill(`テスト用の判断内容-${runId}`);
    await page.locator('textarea[name="rationale"]').fill(`テスト用の根拠-${runId}`);
    await page.getByLabel("参照した情報（任意）").fill("予実比較と成果台帳");
    await page.getByRole("button", { name: "記録する" }).click();
    await expect(page.getByText("判断を記録しました。")).toBeVisible();
    await expect(page.getByText(`E2E判断-${runId}`)).toBeVisible();
    await expect(page.getByText(`根拠: テスト用の根拠-${runId}`)).toBeVisible();
  });

  test("viewer sees records but cannot record", async ({ page }) => {
    await signIn(page, "viewer@example.com");
    await page.goto("/organizations/development-organization/decisions");
    await expect(page.getByRole("heading", { name: "記録一覧" })).toBeVisible();
    await expect(page.getByRole("button", { name: "記録する" })).toHaveCount(0);
  });
});
