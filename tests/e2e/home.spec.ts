import { expect, test } from "@playwright/test";

test.describe("foundation smoke", () => {
  test("shows the product foundation page", async ({ page }) => {
    await page.goto("/");

    await expect(page).toHaveTitle("簡易管理会計");
    await expect(page.getByRole("heading", { name: "簡易管理会計プラットフォーム" })).toBeVisible();
    await expect(page.getByText("入出金ベースの収支記録")).toBeVisible();
    await expect(page.getByText("組織分離と監査イベント")).toBeVisible();
    await expect(page.getByRole("link", { name: "ログイン" })).toBeVisible();
  });

  test("shows the development sign-in form", async ({ page }) => {
    await page.goto("/signin");

    await expect(page.getByRole("heading", { name: "ログイン" })).toBeVisible();
    await expect(page.getByLabel("メールアドレス")).toBeVisible();
    await expect(page.getByLabel("パスワード")).toBeVisible();
    await expect(page.getByRole("button", { name: "開発用アカウントでログイン" })).toBeVisible();
  });

  test("shows a safe error for invalid credentials", async ({ page }) => {
    await page.goto("/signin");
    await page.getByLabel("メールアドレス").fill("owner@example.com");
    await page.getByLabel("パスワード").fill("wrong-password");
    await page.getByRole("button", { name: "開発用アカウントでログイン" }).click();

    await expect(page).toHaveURL(/\/signin\?error=credentials/);
    await expect(
      page.getByText("メールアドレスまたはパスワードが正しくありません。"),
    ).toBeVisible();
  });

  test("signs in as viewer, hides admin audit events, and signs out", async ({ page }) => {
    await page.goto("/signin");
    await page.getByLabel("メールアドレス").fill("viewer@example.com");
    await page.getByLabel("パスワード").fill("development-only-password");
    await page.getByRole("button", { name: "開発用アカウントでログイン" }).click();

    await expect(page).toHaveURL("/");
    await expect(page.getByText("閲覧者", { exact: true })).toBeVisible();
    await expect(page.getByText("organization.seeded")).not.toBeVisible();

    await page.getByRole("button", { name: "ログアウト" }).click();
    await expect(page.getByRole("link", { name: "ログイン" })).toBeVisible();
  });

  test("signs in as the seeded owner and shows the organization membership", async ({ page }) => {
    await page.goto("/signin");
    await page.getByLabel("メールアドレス").fill("owner@example.com");
    await page.getByLabel("パスワード").fill("development-only-password");
    await page.getByRole("button", { name: "開発用アカウントでログイン" }).click();

    await expect(page).toHaveURL("/");
    await expect(page.getByRole("heading", { name: "ログイン中のユーザー" })).toBeVisible();
    await expect(page.getByText("owner@example.com")).toBeVisible();
    await expect(page.getByText("開発株式会社", { exact: true })).toBeVisible();
    await expect(page.getByText("オーナー", { exact: true })).toBeVisible();
    await expect(page.getByText("organization.seeded")).toBeVisible();
  });
});
