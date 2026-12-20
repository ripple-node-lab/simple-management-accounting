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

test.describe("profitability analysis", () => {
  test("viewer sees department profitability with allocation and unassigned rows", async ({
    page,
  }) => {
    const memo = uniqueName("採算E2E");
    // テスト間の衝突を避けるためランダムな月を使う（明細は古い日付でもよい）
    const year = 2040 + Math.floor(Math.random() * 50);
    const monthNumber = 4 + Math.floor(Math.random() * 9);
    const targetMonth = `${year}-${String(monthNumber).padStart(2, "0")}`;

    await signIn(page, "editor@example.com");
    // 収入: 営業部に直接指定
    await page.goto("/organizations/development-organization/transactions");
    const form = page.locator("form").filter({ has: page.locator('input[name="occurredOn"]') });
    await form.locator('input[name="occurredOn"]').fill(`${targetMonth}-05`);
    await form.locator('select[name="type"]').selectOption("INCOME");
    await form.locator('input[name="amount"]').fill("100000");
    await form.locator('select[name="departmentId"]').selectOption({ label: "営業部" });
    await form.locator('input[name="description"]').fill(memo);
    await form.getByRole("button", { name: "登録する" }).click();
    await expect(page.getByText("明細を登録しました。")).toBeVisible();

    // 費用: 配賦で営業部に按分
    await form.locator('input[name="occurredOn"]').fill(`${targetMonth}-10`);
    await form.locator('select[name="type"]').selectOption("EXPENSE");
    await form.locator('input[name="amount"]').fill("30000");
    await form.locator('input[name="description"]').fill(`${memo}-費`);
    await form.getByRole("button", { name: "登録する" }).click();
    await expect(page.getByText("明細を登録しました。")).toBeVisible();

    const row = page
      .getByRole("row")
      .filter({ hasText: `${memo}-費` })
      .first();
    await row.getByRole("link", { name: "訂正・削除" }).click();
    await page.getByLabel("配賦行1の部門").selectOption({ label: "営業部" });
    await page.getByLabel("配賦行1の金額").fill("20000");
    await page.getByRole("button", { name: "配賦を保存する" }).click();
    await expect(page.getByText(/配賦を1行保存しました。/)).toBeVisible();

    // 採算画面
    await page.goto(
      `/organizations/development-organization/profitability?month=${targetMonth}&dimension=department`,
    );
    await expect(page.getByRole("heading", { name: /採算分析/ })).toBeVisible();
    await expect(page.getByText("会計上の利益ではありません。")).toBeVisible();

    const salesRow = page.getByRole("row").filter({ hasText: "営業部" }).first();
    await expect(salesRow).toContainText("100,000");
    await expect(salesRow).toContainText("20,000");
    await expect(salesRow).toContainText("80,000");

    // 未配賦10000が未割当行に見える
    const unassignedRow = page.getByRole("row").filter({ hasText: "未割当" }).first();
    await expect(unassignedRow).toContainText("10,000");

    // 合計行
    const totalRow = page.getByRole("row").filter({ hasText: "合計" }).first();
    await expect(totalRow).toContainText("30,000");
  });

  test("shows a simple-estimate note when no allocations exist in the month", async ({ page }) => {
    // ランダム月空間（2040-2089）と衝突しない固定月に明細だけ置く
    await signIn(page, "editor@example.com");
    await page.goto("/organizations/development-organization/transactions");
    const form = page.locator("form").filter({ has: page.locator('input[name="occurredOn"]') });
    await form.locator('input[name="occurredOn"]').fill("2038-06-05");
    await form.locator('select[name="type"]').selectOption("EXPENSE");
    await form.locator('input[name="amount"]').fill("1000");
    await form.locator('select[name="departmentId"]').selectOption({ label: "営業部" });
    await form.getByRole("button", { name: "登録する" }).click();
    await expect(page.getByText("明細を登録しました。")).toBeVisible();

    await page.goto("/organizations/development-organization/profitability?month=2038-06");
    await expect(page.getByText(/配賦の登録がありません/)).toBeVisible();
    // プロジェクト別への切替リンク
    await page.getByRole("link", { name: "プロジェクト別に切替" }).click();
    await expect(page).toHaveURL(/dimension=project/);
    await expect(page.getByRole("heading", { name: /採算分析/ })).toBeVisible();
  });
});
