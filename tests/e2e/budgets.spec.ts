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

test.describe("budgets", () => {
  test("admin creates an initial budget, saves lines, and copies it to a revised version", async ({
    page,
  }) => {
    const initialName = uniqueName("E2E当初予算");
    const revisedName = uniqueName("E2E修正予算");

    await signIn(page, "admin@example.com");
    await page.goto("/organizations/development-organization/budgets");
    await expect(page.getByRole("heading", { name: /予算管理/ })).toBeVisible();

    await page.getByRole("textbox", { name: "年度" }).fill("2026");
    await page.getByLabel("種別").selectOption("INITIAL");
    await page.getByLabel("予算版名").fill(initialName);
    await page.getByRole("button", { name: "登録する" }).click();
    await expect(page.getByText("予算版を登録しました。")).toBeVisible();

    await page
      .getByRole("row")
      .filter({ hasText: initialName })
      .getByRole("link", { name: "予算を編集" })
      .click();
    await expect(page).toHaveURL(/\/budgets\/[^/?]+$/);
    await expect(page.getByText("当初予算").first()).toBeVisible();

    const transportApril = page.getByLabel("交通費 4月");
    await transportApril.fill("50000");
    const suppliesApril = page.getByLabel("消耗品費 4月");
    await suppliesApril.fill("10000");
    await page.getByRole("button", { name: "予算を保存する" }).click();
    await expect(page.getByText(/予算を2行保存しました。/)).toBeVisible();

    await page.goto("/organizations/development-organization/budgets");
    await page.getByRole("textbox", { name: "年度" }).fill("2026");
    await page.getByLabel("種別").selectOption("REVISED");
    await page.getByLabel("予算版名").fill(revisedName);
    await page.getByLabel("コピー元（任意）").selectOption({ label: `2026年度 ${initialName}` });
    await page.getByRole("button", { name: "登録する" }).click();
    await expect(page.getByText("予算版を登録しました。")).toBeVisible();

    await page
      .getByRole("row")
      .filter({ hasText: revisedName })
      .getByRole("link", { name: "予算を編集" })
      .click();
    await expect(page.getByLabel("交通費 4月")).toHaveValue("50000");
    await expect(page.getByLabel("消耗品費 4月")).toHaveValue("10000");

    await page.getByLabel("交通費 4月").fill("45000");
    await page.getByRole("button", { name: "予算を保存する" }).click();
    await expect(page.getByText(/予算を1行保存しました。/)).toBeVisible();
  });

  test("viewer can view budgets but not edit them", async ({ page }) => {
    await signIn(page, "viewer@example.com");
    await page.goto("/organizations/development-organization/budgets");

    await expect(page.getByRole("heading", { name: /予算管理/ })).toBeVisible();
    await expect(page.getByLabel("予算版名")).not.toBeVisible();
  });

  test("rejects a whitespace-only budget name as a form error", async ({ page }) => {
    await signIn(page, "admin@example.com");
    await page.goto("/organizations/development-organization/budgets");

    await page.getByRole("textbox", { name: "年度" }).fill("2026");
    await page.getByLabel("予算版名").fill("   ");
    await page.getByRole("button", { name: "登録する" }).click();
    await expect(page.getByText("予算版の名前を入力してください。")).toBeVisible();
  });
});
