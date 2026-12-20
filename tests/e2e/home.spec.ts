import { expect, test, type Page } from "@playwright/test";
import { openTransactionEdit } from "./transaction-helpers";

async function signIn(page: Page, email: string): Promise<void> {
  await page.goto("/signin");
  await page.getByLabel("メールアドレス").fill(email);
  await page.getByLabel("パスワード").fill("development-only-password");
  await page.getByRole("button", { name: "開発用アカウントでログイン" }).click();
  await expect(page).toHaveURL("/");
}

test.describe("foundation smoke", () => {
  test("shows the product foundation page", async ({ page }) => {
    await page.goto("/");

    await expect(page).toHaveTitle("簡易管理会計");
    await expect(page.getByRole("heading", { name: "簡易管理会計プラットフォーム" })).toBeVisible();
    await expect(page.getByText("入出金ベースの収支記録")).toBeVisible();
    await expect(page.getByText("組織分離と監査イベント")).toBeVisible();
    await expect(page.getByRole("link", { name: "ログイン" })).toBeVisible();
  });

  test("reports application and database health without authentication", async ({ page }) => {
    const response = await page.request.get("/api/health");

    expect(response.status()).toBe(200);
    const body = await response.json();
    expect(body).toMatchObject({ status: "ok", database: "ok" });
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
    await signIn(page, "viewer@example.com");
    await expect(page.getByText("閲覧者", { exact: true })).toBeVisible();
    await expect(page.getByText("organization.seeded")).not.toBeVisible();
    await expect(page.getByRole("link", { name: "操作履歴" })).not.toBeVisible();

    await page.getByRole("button", { name: "ログアウト" }).click();
    await expect(page.getByRole("link", { name: "ログイン" })).toBeVisible();
  });

  test("signs in as the seeded owner and shows the organization membership", async ({ page }) => {
    await signIn(page, "owner@example.com");
    await expect(page.getByRole("heading", { name: "ログイン中のユーザー" })).toBeVisible();
    await expect(page.getByText("owner@example.com")).toBeVisible();
    await expect(page.getByText("開発株式会社", { exact: true })).toBeVisible();
    await expect(page.getByText("オーナー", { exact: true })).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "最近の監査イベント（管理者以上）" }),
    ).toBeVisible();
  });
});

test.describe("accounting registration", () => {
  test("viewer can read transactions and categories without edit controls", async ({ page }) => {
    await signIn(page, "viewer@example.com");

    await page.getByRole("link", { name: "収支明細" }).click();
    await expect(page.getByRole("heading", { name: "開発株式会社 の収支明細" })).toBeVisible();
    await expect(page.getByText("未分類の少額支出")).toBeVisible();
    const uncategorizedSeedRow = page.getByRole("row", { name: /未分類の少額支出/ });
    await expect(
      uncategorizedSeedRow.getByRole("cell", { name: "未分類", exact: true }),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "登録する" })).not.toBeVisible();
    await expect(page.getByRole("link", { name: "訂正・削除" })).not.toBeVisible();

    await page.getByRole("link", { name: "分類管理" }).click();
    await expect(page.getByRole("heading", { name: "開発株式会社 の分類管理" })).toBeVisible();
    await expect(page.getByText("交通費", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "登録する" })).not.toBeVisible();
  });

  test("editor can create, correct, and delete a transaction with matching totals", async ({
    page,
  }) => {
    const unique = `E2E明細${Date.now()}`;
    await signIn(page, "editor@example.com");
    await page.goto("/organizations/development-organization/transactions");

    await page.locator('input[name="occurredOn"]').first().fill("2026-12-18");
    await page.locator('select[name="type"]').first().selectOption("EXPENSE");
    await page.locator('input[name="amount"]').first().fill("1,234.50");
    await page.locator('select[name="categoryId"]').first().selectOption({ label: "交通費" });
    await page.locator('input[name="description"]').first().fill(unique);
    await page.getByRole("button", { name: "登録する" }).click();
    await expect(page.getByText("明細を登録しました。")).toBeVisible();

    await page.getByPlaceholder("摘要を検索").fill(unique);
    await page.getByRole("button", { name: "絞り込む" }).click();
    await expect(page.getByText(unique)).toBeVisible();
    await expect(page.getByText("¥1,234.5", { exact: true })).toBeVisible();
    await expect(page.getByText("-¥1,234.5", { exact: true }).first()).toBeVisible();

    await openTransactionEdit(page, unique);
    await page.locator('input[name="amount"]').fill("1500");
    await page.locator('textarea[name="description"]').fill(`${unique}更新`);
    await page.getByRole("button", { name: "更新する" }).click();
    await expect(page.getByText("明細を更新しました。")).toBeVisible();

    await page.getByPlaceholder("摘要を検索").fill(`${unique}更新`);
    await page.getByRole("button", { name: "絞り込む" }).click();
    await expect(page.getByText(`${unique}更新`)).toBeVisible();
    await expect(page.getByText("-¥1,500", { exact: true }).first()).toBeVisible();

    await openTransactionEdit(page, `${unique}更新`);
    page.once("dialog", (dialog) => void dialog.accept());
    await page.getByRole("button", { name: "削除する" }).click();
    await expect(page.getByText("明細を削除しました。")).toBeVisible();
    await page.getByPlaceholder("摘要を検索").fill(`${unique}更新`);
    await page.getByRole("button", { name: "絞り込む" }).click();
    await expect(page.getByText("条件に一致する明細がありません。")).toBeVisible();
  });

  test("admin can see transaction operation history", async ({ page }) => {
    const unique = `E2E履歴${Date.now()}`;
    await signIn(page, "admin@example.com");
    await page.goto("/organizations/development-organization/transactions");

    await page.locator('input[name="occurredOn"]').first().fill("2026-12-19");
    await page.locator('select[name="type"]').first().selectOption("EXPENSE");
    await page.locator('input[name="amount"]').first().fill("900");
    await page.locator('input[name="description"]').first().fill(unique);
    await page.getByRole("button", { name: "登録する" }).click();
    await page.getByPlaceholder("摘要を検索").fill(unique);
    await page.getByRole("button", { name: "絞り込む" }).click();
    await openTransactionEdit(page, unique);

    await expect(page.getByText("この明細の操作履歴（管理者以上）")).toBeVisible();
    await expect(page.getByText(/transaction\.created/)).toBeVisible();

    page.once("dialog", (dialog) => void dialog.accept());
    await page.getByRole("button", { name: "削除する" }).click();
    await expect(page.getByText("明細を削除しました。")).toBeVisible();

    await page.goto("/organizations/development-organization/audit");
    await expect(page.getByRole("heading", { name: "開発株式会社 の操作履歴" })).toBeVisible();
    await expect(page.getByText(/transaction\.deleted/).first()).toBeVisible();
  });

  test("admin can create, rename, and deactivate a category", async ({ page }) => {
    const unique = `E2E分類${Date.now()}`;
    const renamed = `${unique}改`;
    await signIn(page, "admin@example.com");
    await page.goto("/organizations/development-organization/categories");

    await page.locator('input[name="name"]').fill(unique);
    await page.locator('select[name="type"]').selectOption("EXPENSE");
    await page.locator('input[name="sortOrder"]').fill("77");
    await page.getByRole("button", { name: "登録する" }).click();
    await expect(page.getByText("分類を登録しました。")).toBeVisible();

    const row = page.getByRole("row", { name: new RegExp(unique) });
    await expect(row).toBeVisible();
    await row.getByRole("link", { name: "編集" }).click();
    await expect(page).toHaveURL(/\/edit$/);
    await page.locator('input[name="name"]').fill(renamed);
    await page.locator('input[name="sortOrder"]').fill("88");
    await page.getByLabel("有効な分類として使う").uncheck();
    await page.getByRole("button", { name: "更新する" }).click();
    await expect(page.getByText("分類を更新しました。")).toBeVisible();

    const updatedRow = page.getByRole("row", { name: new RegExp(renamed) });
    await expect(updatedRow).toContainText("無効");
    await expect(updatedRow).toContainText("88");
  });
});
