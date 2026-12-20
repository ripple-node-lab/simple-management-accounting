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

test.describe("outcome evidences and links", () => {
  test("editor records evidence with a link and removes it", async ({ page }) => {
    const title = uniqueName("E2E証拠");
    await signIn(page, "editor@example.com");
    await createOutcomeAndOpenDetail(page, title);

    await page.getByLabel("証拠の種類").selectOption("LINK");
    await page.getByLabel("記録日").fill("2026-06-15");
    await page.getByLabel("内容").fill("公開記事を投稿");
    await page.getByLabel("URL（リンクの場合は必須）").fill("https://example.com/article");
    await page.getByRole("button", { name: "証拠を登録する" }).click();
    await expect(page.getByText("証拠を登録しました。")).toBeVisible();
    await expect(page.getByText("公開記事を投稿")).toBeVisible();

    await page.getByLabel("証拠「公開記事を投稿」を削除").click();
    await expect(page.getByText("証拠を削除しました。")).toBeVisible();
    await expect(page.getByText("証拠はまだありません。")).toBeVisible();
  });

  test("link evidence requires a URL", async ({ page }) => {
    const title = uniqueName("E2E証拠検証");
    await signIn(page, "editor@example.com");
    await createOutcomeAndOpenDetail(page, title);

    await page.getByLabel("証拠の種類").selectOption("LINK");
    await page.getByLabel("記録日").fill("2026-06-15");
    await page.getByLabel("内容").fill("URLなし");
    await page.getByRole("button", { name: "証拠を登録する" }).click();
    await expect(page.getByText("リンクの場合はURLを入力してください。")).toBeVisible();
  });

  test("editor records used-by relation and duplicate is rejected", async ({ page }) => {
    const title = uniqueName("E2E関係");
    await signIn(page, "editor@example.com");
    await createOutcomeAndOpenDetail(page, title);
    await expect(page.getByText(/重複集計されません/)).toBeVisible();

    await page.locator('select[name="relation"]').selectOption("USED_BY");
    await page.getByLabel("部門（どちらか一方）").selectOption({ label: "営業部" });
    await page.getByRole("button", { name: "関係を登録する" }).click();
    await expect(page.getByText("関係を登録しました。")).toBeVisible();
    await expect(page.locator("ul").getByText("利用先").first()).toBeVisible();

    // 同じ組合せは重複エラー
    await page.locator('select[name="relation"]').selectOption("USED_BY");
    await page.getByLabel("部門（どちらか一方）").selectOption({ label: "営業部" });
    await page.getByRole("button", { name: "関係を登録する" }).click();
    await expect(page.getByText("同じ関係がすでに登録されています。")).toBeVisible();
  });
});
