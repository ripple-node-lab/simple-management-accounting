import { expect, test, type Page } from "@playwright/test";

async function signIn(page: Page, email: string): Promise<void> {
  await page.goto("/signin");
  await page.getByLabel("メールアドレス").fill(email);
  await page.getByLabel("パスワード").fill("development-only-password");
  await page.getByRole("button", { name: "開発用アカウントでログイン" }).click();
  await expect(page).toHaveURL("/");
}

async function signOut(page: Page): Promise<void> {
  await page.goto("/");
  await page.getByRole("button", { name: "ログアウト" }).click();
  await expect(page.getByRole("link", { name: "ログイン" })).toBeVisible();
}

function uniqueName(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

test.describe("management units", () => {
  test("admin creates a department and project, editor assigns them to a transaction", async ({
    page,
  }) => {
    const departmentName = uniqueName("E2E部門");
    const projectName = uniqueName("E2Eプロジェクト");

    await signIn(page, "admin@example.com");
    await page.goto("/organizations/development-organization/departments");
    await expect(page.getByRole("heading", { name: /部門管理/ })).toBeVisible();
    await page.getByPlaceholder("例: 営業部").fill(departmentName);
    await page.getByRole("button", { name: "登録する" }).click();
    await expect(page.getByText("部門を登録しました。")).toBeVisible();
    await expect(page.getByRole("row").filter({ hasText: departmentName }).first()).toBeVisible();

    await page.goto("/organizations/development-organization/projects");
    await page.getByPlaceholder("例: 新サービス開発").fill(projectName);
    await page.getByRole("button", { name: "登録する" }).click();
    await expect(page.getByText("プロジェクトを登録しました。")).toBeVisible();

    await signOut(page);
    await signIn(page, "editor@example.com");
    await page.goto("/organizations/development-organization/transactions");
    const description = uniqueName("E2E部門付き明細");
    await page.getByLabel("日付", { exact: true }).fill("2026-12-18");
    await page.getByLabel(/金額/).fill("4321");
    await page.getByLabel("部門（任意）").selectOption({ label: departmentName });
    await page.getByLabel("プロジェクト（任意）").selectOption({ label: projectName });
    await page.getByLabel("摘要").fill(description);
    await page.getByRole("button", { name: "登録する" }).click();
    await expect(page.getByText("明細を登録しました。")).toBeVisible();

    const row = page.getByRole("row").filter({ hasText: description }).first();
    await expect(row).toContainText(departmentName);
    await expect(row).toContainText(projectName);

    await page.getByLabel("部門で絞り込み").selectOption({ label: departmentName });
    await page.getByRole("button", { name: "絞り込む" }).click();
    await expect(page.getByRole("row").filter({ hasText: description }).first()).toBeVisible();
    await expect(page.getByRole("row").filter({ hasText: "営業訪問の交通費" })).toHaveCount(0);
  });

  test("dashboard shows department and project breakdown with unassigned row", async ({ page }) => {
    await signIn(page, "viewer@example.com");
    await page.goto("/organizations/development-organization/dashboard?month=2026-12");

    await expect(
      page.getByRole("heading", { name: "対象月の部門別・プロジェクト別集計" }),
    ).toBeVisible();
    await expect(page.getByText("営業部").first()).toBeVisible();
    await expect(page.getByText("未割当").first()).toBeVisible();
  });

  test("viewer cannot manage departments", async ({ page }) => {
    await signIn(page, "viewer@example.com");
    await page.goto("/organizations/development-organization/departments");

    await expect(page.getByRole("heading", { name: /部門管理/ })).toBeVisible();
    await expect(page.getByPlaceholder("例: 営業部")).not.toBeVisible();
    await expect(page.getByRole("link", { name: "編集" })).not.toBeVisible();
  });

  test("admin deactivates a department and it disappears from new transaction choices", async ({
    page,
  }) => {
    const departmentName = uniqueName("E2E無効化部門");

    await signIn(page, "admin@example.com");
    await page.goto("/organizations/development-organization/departments");
    await page.getByPlaceholder("例: 営業部").fill(departmentName);
    await page.getByRole("button", { name: "登録する" }).click();
    await expect(page.getByText("部門を登録しました。")).toBeVisible();

    await page
      .getByRole("row")
      .filter({ hasText: departmentName })
      .first()
      .getByRole("link", { name: "編集" })
      .click();
    await expect(page).toHaveURL(/\/edit$/);
    await page.getByLabel("有効な部門として使う").uncheck();
    await page.getByRole("button", { name: "更新する" }).click();
    await expect(page.getByText("部門を更新しました。")).toBeVisible();
    await expect(page.getByRole("row").filter({ hasText: departmentName }).first()).toContainText(
      "無効",
    );

    await page.goto("/organizations/development-organization/transactions");
    await expect(
      page.getByLabel("部門（任意）").getByRole("option", { name: departmentName }),
    ).toHaveCount(0);
  });
});
