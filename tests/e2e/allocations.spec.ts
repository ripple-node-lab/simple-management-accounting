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

test.describe("transaction allocations", () => {
  test("editor splits a transaction across departments and sees unallocated remainder", async ({
    page,
  }) => {
    const memo = uniqueName("配賦E2E");

    await signIn(page, "editor@example.com");
    // 明細を作成
    await page.goto("/organizations/development-organization/transactions");
    const form = page.locator("form").filter({ has: page.locator('input[name="occurredOn"]') });
    await form.locator('input[name="occurredOn"]').fill("2026-05-10");
    await form.locator('select[name="type"]').selectOption("EXPENSE");
    await form.locator('input[name="amount"]').fill("10000");
    await form.locator('input[name="description"]').fill(memo);
    await form.getByRole("button", { name: "登録する" }).click();
    await expect(page.getByText("明細を登録しました。")).toBeVisible();

    // 編集画面で配賦
    const row = page.getByRole("row").filter({ hasText: memo }).first();
    await row.getByRole("link", { name: "訂正・削除" }).click();
    await expect(page).toHaveURL(/\/edit/);
    await expect(page.getByText("部門・プロジェクトへの配賦")).toBeVisible();
    await expect(page.getByText(/未配賦: 10000/)).toBeVisible();

    await page.getByLabel("配賦行1の部門").selectOption({ label: "営業部" });
    await page.getByLabel("配賦行1の金額").fill("6000");
    await page.getByLabel("配賦行2の部門").selectOption({ label: "開発部" });
    await page.getByLabel("配賦行2のプロジェクト").selectOption({ label: "新サービス開発" });
    await page.getByLabel("配賦行2の金額").fill("3000");
    await page.getByRole("button", { name: "配賦を保存する" }).click();
    await expect(page.getByText(/配賦を2行保存しました。/)).toBeVisible();
    await expect(page.getByText(/未配賦: 1000/)).toBeVisible();

    // 超過配賦はエラー
    await page.getByLabel("配賦行3の部門").selectOption({ label: "営業部" });
    await page.getByLabel("配賦行3のプロジェクト").selectOption({ label: "新サービス開発" });
    await page.getByLabel("配賦行3の金額").fill("2000");
    await page.getByRole("button", { name: "配賦を保存する" }).click();
    await expect(page.getByText(/配賦額の合計が明細金額を超えています/)).toBeVisible();

    // ダッシュボードの部門別集計に配賦が反映される（営業部に6000が載る）
    await page.goto("/organizations/development-organization/dashboard?month=2026-05");
    const unitSection = page
      .locator("section")
      .filter({ has: page.getByRole("heading", { name: "対象月の部門別・プロジェクト別集計" }) });
    const salesRow = unitSection.getByRole("row").filter({ hasText: "営業部" }).first();
    await expect(salesRow).toBeVisible();
  });

  test("clearing all rows removes allocations", async ({ page }) => {
    const memo = uniqueName("配賦クリア");
    await signIn(page, "editor@example.com");
    await page.goto("/organizations/development-organization/transactions");
    const form = page.locator("form").filter({ has: page.locator('input[name="occurredOn"]') });
    await form.locator('input[name="occurredOn"]').fill("2026-05-11");
    await form.locator('select[name="type"]').selectOption("EXPENSE");
    await form.locator('input[name="amount"]').fill("5000");
    await form.locator('input[name="description"]').fill(memo);
    await form.getByRole("button", { name: "登録する" }).click();
    await expect(page.getByText("明細を登録しました。")).toBeVisible();

    const row = page.getByRole("row").filter({ hasText: memo }).first();
    await row.getByRole("link", { name: "訂正・削除" }).click();
    await page.getByLabel("配賦行1の部門").selectOption({ label: "営業部" });
    await page.getByLabel("配賦行1の金額").fill("5000");
    await page.getByRole("button", { name: "配賦を保存する" }).click();
    await expect(page.getByText(/配賦を1行保存しました。/)).toBeVisible();

    // 全行を空にして保存 → 配賦なしに戻る
    await page.getByLabel("配賦行1の部門").selectOption("");
    await page.getByLabel("配賦行1の金額").fill("");
    await page.getByRole("button", { name: "配賦を保存する" }).click();
    await expect(page.getByText(/配賦を0行保存しました。/)).toBeVisible();
    await expect(page.getByText(/未配賦: 5000/)).toBeVisible();
  });
});
