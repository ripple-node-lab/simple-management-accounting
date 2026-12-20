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

test.describe("budget variance on dashboard", () => {
  test("shows budget vs actual rows with variance, achievement rate, and favorable labels", async ({
    page,
  }) => {
    // 共有開発DBで再実行されても混ざらないよう、実行ごとに異なる年月を使う
    const fiscalYear = 2040 + Math.floor(Math.random() * 50);
    // 開発組織は4月始まりなので、同じ年度に収まる4-12月から選ぶ
    const monthNumber = 4 + Math.floor(Math.random() * 9);
    const targetMonth = `${fiscalYear}-${String(monthNumber).padStart(2, "0")}`;
    const budgetName = uniqueName("E2E予実予算");
    const transactionMemo = uniqueName("予実テスト売上");

    await signIn(page, "admin@example.com");

    // 予算版を作成して4月の売上予算を登録
    await page.goto("/organizations/development-organization/budgets");
    await page.getByRole("textbox", { name: "年度" }).fill(String(fiscalYear));
    await page.getByLabel("種別").selectOption("INITIAL");
    await page.getByLabel("予算版名").fill(budgetName);
    await page.getByRole("button", { name: "登録する" }).click();
    await expect(page.getByText("予算版を登録しました。")).toBeVisible();

    await page
      .getByRole("row")
      .filter({ hasText: budgetName })
      .getByRole("link", { name: "予算を編集" })
      .click();
    await page.getByLabel(`売上 ${monthNumber}月`).fill("1000000");
    await page.getByLabel(`交通費 ${monthNumber}月`).fill("50000");
    await page.getByRole("button", { name: "予算を保存する" }).click();
    await expect(page.getByText(/予算を2行保存しました。/)).toBeVisible();

    // 実績を登録: 売上 1,200,000 (予算超過=有利), 交通費 60,000 (予算超過=不利)
    async function createTransaction(input: {
      occurredOn: string;
      type: "INCOME" | "EXPENSE";
      amount: string;
      category: string;
      description?: string;
    }): Promise<void> {
      await page.goto("/organizations/development-organization/transactions");
      const form = page.locator("form").filter({ has: page.locator('input[name="occurredOn"]') });
      await form.locator('input[name="occurredOn"]').fill(input.occurredOn);
      await form.locator('select[name="type"]').selectOption(input.type);
      await form.locator('input[name="amount"]').fill(input.amount);
      await form.locator('select[name="categoryId"]').selectOption({ label: input.category });
      if (input.description) {
        await form.locator('input[name="description"]').fill(input.description);
      }
      await form.getByRole("button", { name: "登録する" }).click();
      await expect(page.getByText("明細を登録しました。")).toBeVisible();
    }

    await createTransaction({
      occurredOn: `${targetMonth}-10`,
      type: "INCOME",
      amount: "1200000",
      category: "売上",
      description: transactionMemo,
    });
    await createTransaction({
      occurredOn: `${targetMonth}-15`,
      type: "EXPENSE",
      amount: "60000",
      category: "交通費",
    });

    // ダッシュボードで予実比較を確認
    await page.goto(`/organizations/development-organization/dashboard?month=${targetMonth}`);
    await expect(page.getByRole("heading", { name: "対象月の予実比較" })).toBeVisible();
    await expect(
      page.getByText(
        "差異は「実績−予算」です。収入は差異がプラスなら有利、支出はマイナスなら有利です。",
      ),
    ).toBeVisible();

    const incomeRow = page.getByRole("row").filter({ hasText: "売上" }).first();
    await expect(incomeRow).toContainText("120.0%");
    await expect(incomeRow.getByText("有利")).toBeVisible();

    const expenseRow = page.getByRole("row").filter({ hasText: "交通費" }).first();
    await expect(expenseRow).toContainText("120.0%");
    await expect(expenseRow.getByText("不利")).toBeVisible();

    // ドリルダウン: 売上行の明細リンクから月と分類でフィルタされた明細へ
    await incomeRow.getByRole("link", { name: "明細" }).click();
    await expect(page).toHaveURL(/transactions\?/);
    await expect(page.getByText(transactionMemo)).toBeVisible();

    // 予算版セレクタで自分の予算版を選択できる
    await page.goto(`/organizations/development-organization/dashboard?month=${targetMonth}`);
    await expect(page.getByLabel("予算版")).toBeVisible();
    await page.getByLabel("予算版").selectOption({ label: `${budgetName}（当初）` });
    await page.getByRole("button", { name: "適用" }).click();
    await expect(page).toHaveURL(/budgetId=/);
    await expect(page.getByRole("row").filter({ hasText: "売上" }).first()).toContainText("120.0%");
  });

  test("shows a guidance message when no budget exists for the fiscal year", async ({ page }) => {
    await signIn(page, "admin@example.com");
    // 2099年度は予算版が存在しないはず
    await page.goto("/organizations/development-organization/dashboard?month=2099-04");
    await expect(page.getByRole("heading", { name: "対象月の予実比較" })).toBeVisible();
    await expect(page.getByText(/の予算版がありません/)).toBeVisible();
  });
});
