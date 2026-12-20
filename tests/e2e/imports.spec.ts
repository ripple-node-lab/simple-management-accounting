import { expect, test, type Page } from "@playwright/test";
import { openTransactionEdit } from "./transaction-helpers";

async function signIn(page: Page, email: string): Promise<void> {
  await page.goto("/signin");
  await page.getByLabel("メールアドレス").fill(email);
  await page.getByLabel("パスワード").fill("development-only-password");
  await page.getByRole("button", { name: "開発用アカウントでログイン" }).click();
  await expect(page).toHaveURL("/");
}

async function uploadCsv(page: Page, fileName: string, content: string): Promise<void> {
  await page.goto("/organizations/development-organization/imports");
  await page.locator('input[name="file"]').setInputFiles({
    name: fileName,
    mimeType: "text/csv",
    buffer: Buffer.from(content, "utf8"),
  });
  await page.getByRole("button", { name: "アップロードして列対応へ進む" }).click();
  await expect(page).toHaveURL(/\/imports\/[^/?]+$/);
}

test.describe("CSV import wizard", () => {
  test("viewer can read import history without upload controls", async ({ page }) => {
    await signIn(page, "viewer@example.com");
    await page.getByRole("link", { name: "CSV取込" }).click();

    await expect(page.getByRole("heading", { name: "開発株式会社 のCSV取込" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "取込履歴" })).toBeVisible();
    await expect(page.locator('input[name="file"]')).not.toBeVisible();
    await expect(
      page.getByRole("button", { name: "アップロードして列対応へ進む" }),
    ).not.toBeVisible();
  });

  test("editor validates a CSV and imports only valid non-duplicate rows", async ({ page }) => {
    const unique = `${Date.now()}`;
    const duplicateDescription = `E2E重複${unique}`;
    const validDescription = `E2E正常${unique}`;
    await signIn(page, "editor@example.com");
    await uploadCsv(
      page,
      `partial-${unique}.csv`,
      `取引日,収支区分,金額,分類,摘要,通貨
2026/12/20,支出,"1,200",交通費,${duplicateDescription},JPY
2026-12-20,支出,1200,交通費,${duplicateDescription},JPY
2026-13-01,支出,999,交通費,E2Eエラー${unique},JPY
2026-12-21,支出,500,交通費,${validDescription},JPY
`,
    );

    await expect(page.getByText("日付列")).toBeVisible();
    await page.getByRole("button", { name: "検証・プレビューを更新" }).click();
    await expect(
      page.getByText("検証しました。正常3件、エラー1件、重複候補2件です。"),
    ).toBeVisible();
    await expect(page.getByText("CSV内の別行と一致します").first()).toBeVisible();
    await expect(page.getByText("存在する日付")).toBeVisible();

    await page.getByRole("button", { name: "正常行を取り込む" }).click();
    await expect(
      page.getByText("取り込みました。登録1件、重複候補スキップ2件、エラー1件です。"),
    ).toBeVisible();
    await expect(page.getByText("取込済み").first()).toBeVisible();

    await page.goto(
      `/organizations/development-organization/transactions?q=${encodeURIComponent(validDescription)}`,
    );
    await expect(page.getByText(validDescription)).toBeVisible();
    await expect(page.getByText("-¥500", { exact: true }).first()).toBeVisible();
    await openTransactionEdit(page, validDescription);
    await expect(page.getByText("CSV取込元:")).toBeVisible();
    await expect(page.getByRole("link", { name: `partial-${unique}.csv` })).toBeVisible();

    await page.goto(
      `/organizations/development-organization/transactions?q=${encodeURIComponent(duplicateDescription)}`,
    );
    await expect(page.getByText("条件に一致する明細がありません。")).toBeVisible();
  });

  test("editor can explicitly include confirmed duplicate candidates", async ({ page }) => {
    const unique = `${Date.now()}`;
    const description = `E2E重複許可${unique}`;
    await signIn(page, "editor@example.com");
    await uploadCsv(
      page,
      `duplicates-${unique}.csv`,
      `取引日,収支区分,金額,分類,摘要,通貨
2026-12-22,支出,800,交通費,${description},JPY
2026-12-22,支出,800,交通費,${description},JPY
`,
    );

    await page.getByRole("button", { name: "検証・プレビューを更新" }).click();
    await expect(
      page.getByText("検証しました。正常2件、エラー0件、重複候補2件です。"),
    ).toBeVisible();
    await page.getByLabel("内容を確認した重複候補も取り込む").check();
    await page.getByRole("button", { name: "正常行を取り込む" }).click();
    await expect(
      page.getByText("取り込みました。登録2件、重複候補スキップ0件、エラー0件です。"),
    ).toBeVisible();

    await page.goto(
      `/organizations/development-organization/transactions?q=${encodeURIComponent(description)}`,
    );
    await expect(page.getByText(description)).toHaveCount(2);
  });

  test("editor can cancel an uploaded batch before validation", async ({ page }) => {
    const unique = `${Date.now()}`;
    await signIn(page, "editor@example.com");
    await uploadCsv(page, `cancel-${unique}.csv`, `取引日,収支区分,金額\n2026-12-23,支出,100\n`);

    page.once("dialog", (dialog) => void dialog.accept());
    await page.getByRole("button", { name: "全件取消" }).click();
    await expect(page.getByText("取込を取消しました。明細は登録されていません。")).toBeVisible();
    await expect(page.getByText("取消済み").first()).toBeVisible();
  });
});
