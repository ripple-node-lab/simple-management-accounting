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

async function createOutcomeAndOpenDetail(page: Page, title: string): Promise<void> {
  await page.goto("/organizations/development-organization/outcomes");
  await page.getByLabel("タイトル").fill(title);
  await page.getByLabel("種類").selectOption("TECHNOLOGY");
  await page.getByRole("button", { name: "登録する" }).click();
  await expect(page.getByText("成果を登録しました。")).toBeVisible();
  await page
    .getByRole("row")
    .filter({ hasText: title })
    .getByRole("link", { name: "詳細" })
    .click();
  await expect(page).toHaveURL(/\/outcomes\/[^/?]+$/);
}

test.describe("outcome valuations", () => {
  test("editor records a reference valuation shown as 参考値 with assumptions", async ({
    page,
  }) => {
    const title = uniqueName("E2E換算");
    await signIn(page, "editor@example.com");
    await createOutcomeAndOpenDetail(page, title);

    await page.locator('select[name="method"]').selectOption("COST_SAVING");
    await page.locator('select[name="uncertainty"]').selectOption("HIGH");
    await page.locator('input[name="amount"]').fill("500000");
    await expect(async () => {
      await page.locator('input[name="valuedOn"]').fill("2026-06-30");
      expect(await page.locator('input[name="valuedOn"]').inputValue()).toBe("2026-06-30");
    }).toPass();
    await page.locator('textarea[name="assumptions"]').fill("外部委託費用月10万円×5か月を前提");
    await page.getByRole("button", { name: "参考換算を登録する" }).click();
    await expect(page.getByText("参考換算を登録しました。")).toBeVisible();
    await expect(page.locator("ul").getByText("参考値", { exact: true })).toBeVisible();
    await expect(page.getByText("500,000 JPY")).toBeVisible();
    await expect(page.getByText("前提: 外部委託費用月10万円×5か月を前提")).toBeVisible();
    await expect(page.getByText(/不確実性: 高/)).toBeVisible();
  });

  test("valuation can be removed", async ({ page }) => {
    const title = uniqueName("E2E換算削除");
    await signIn(page, "editor@example.com");
    await createOutcomeAndOpenDetail(page, title);

    await page.locator('input[name="amount"]').fill("1000");
    await expect(async () => {
      await page.locator('input[name="valuedOn"]').fill("2026-07-01");
      expect(await page.locator('input[name="valuedOn"]').inputValue()).toBe("2026-07-01");
    }).toPass();
    await page.locator('textarea[name="assumptions"]').fill("前提メモ");
    await page.getByRole("button", { name: "参考換算を登録する" }).click();
    await expect(page.getByText("参考換算を登録しました。")).toBeVisible();

    await page.getByRole("button", { name: /参考換算「2026-07-01」を削除/ }).click();
    await expect(page.getByText("参考換算を削除しました。")).toBeVisible();
    await expect(page.getByText("参考換算はまだありません。")).toBeVisible();
  });
});
