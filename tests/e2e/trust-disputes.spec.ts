import { expect, test, type Page } from "@playwright/test";

async function signIn(page: Page, email: string): Promise<void> {
  await page.goto("/signin");
  await page.getByLabel("メールアドレス").fill(email);
  await page.getByLabel("パスワード").fill("development-only-password");
  await page.getByRole("button", { name: "開発用アカウントでログイン" }).click();
  await expect(page).toHaveURL("/");
}

async function recordEvent(page: Page, rationale: string): Promise<void> {
  await page.goto("/organizations/development-organization/trust");
  await expect(async () => {
    await page.locator('input[name="occurredOn"]').fill("2026-06-15");
    expect(await page.locator('input[name="occurredOn"]').inputValue()).toBe("2026-06-15");
  }).toPass();
  await page.locator('textarea[name="rationale"]').fill(rationale);
  await page.getByRole("button", { name: "記録する" }).click();
  await expect(page.getByText("信用イベントを記録しました。")).toBeVisible();
}

test.describe("trust disputes and profile", () => {
  test("editor files a dispute and it appears as OPEN", async ({ page }) => {
    const rationale = `E2E異議対象-${Date.now().toString(36)}`;
    await signIn(page, "editor@example.com");
    await recordEvent(page, rationale);

    const item = page.locator("li").filter({ hasText: rationale }).first();
    await item.getByText("異議を申し立てる").click();
    await item.getByLabel(/異議の理由/).fill(`根拠の日付が違う-${Date.now().toString(36)}`);
    await item.getByRole("button", { name: "申し立て" }).click();
    await expect(page.getByText("異議を申し立てました。")).toBeVisible();
    await expect(page.getByText("異議申し立て中").first()).toBeVisible();
    await expect(page.getByText(/根拠の日付が違う/).first()).toBeVisible();
  });

  test("filer can withdraw own dispute", async ({ page }) => {
    const rationale = `E2E取下げ-${Date.now().toString(36)}`;
    await signIn(page, "editor@example.com");
    await recordEvent(page, rationale);

    const item = page.locator("li").filter({ hasText: rationale }).first();
    await item.getByText("異議を申し立てる").click();
    await item.getByLabel(/異議の理由/).fill(`取り下げテスト-${Date.now().toString(36)}`);
    await item.getByRole("button", { name: "申し立て" }).click();
    await expect(page.getByText("異議を申し立てました。")).toBeVisible();

    await item.getByRole("button", { name: "取り下げ" }).click();
    await expect(page.getByText("異議を更新しました。")).toBeVisible();
    await expect(page.getByText("異議取り下げ").first()).toBeVisible();
  });

  test("profile page separates self and third-party counts", async ({ page }) => {
    const rationale = `E2Eプロフィール-${Date.now().toString(36)}`;
    await signIn(page, "editor@example.com");
    await recordEvent(page, rationale);

    // プロフィールリンクを辿る
    await page
      .locator("li")
      .filter({ hasText: rationale })
      .first()
      .getByRole("link", { name: "プロフィール" })
      .click();
    await expect(page).toHaveURL(/\/trust\/profile\//);
    await expect(page.getByRole("heading", { name: /信用プロフィール/ })).toBeVisible();
    await expect(page.getByText("種類別の件数")).toBeVisible();
    // 自己/第三者の列が区別されている
    await expect(page.getByRole("columnheader", { name: "自己評価" })).toBeVisible();
    await expect(page.getByRole("columnheader", { name: "第三者評価" })).toBeVisible();
    // スコア非採用の注記があり、数値スコアの列はない
    await expect(page.getByText(/スコアや合計への統合は行わず/)).toBeVisible();
    await expect(page.getByRole("columnheader", { name: "スコア" })).toHaveCount(0);
  });
});
