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

test.describe("outcomes ledger", () => {
  test("editor registers an outcome and tracks its lifecycle", async ({ page }) => {
    const title = uniqueName("E2E成果");
    await signIn(page, "editor@example.com");
    await page.goto("/organizations/development-organization/outcomes");
    await expect(page.getByRole("heading", { name: /成果台帳/ })).toBeVisible();
    await expect(page.getByText("金銭換算や単一スコアへの統合は行いません")).toBeVisible();

    await page.getByLabel("タイトル").fill(title);
    await page.getByLabel("種類").selectOption("SOFTWARE");
    await page.getByLabel("発生元の部門（任意）").selectOption({ label: "開発部" });
    await page.getByRole("button", { name: "登録する" }).click();
    await expect(page.getByText("成果を登録しました。")).toBeVisible();

    await page
      .getByRole("row")
      .filter({ hasText: title })
      .getByRole("link", { name: "詳細" })
      .click();
    await expect(page).toHaveURL(/\/outcomes\/[^/?]+$/);
    await expect(page.getByRole("heading", { name: title })).toBeVisible();
    // ライフサイクルの初期状態は提案
    await expect(page.getByText("提案", { exact: true }).first()).toBeVisible();

    await page.getByLabel("状態を変更").selectOption("IN_PROGRESS");
    await page.getByRole("button", { name: "変更する" }).click();
    await expect(page.getByText("状態を更新しました。")).toBeVisible();
    // 進行中までのステップが強調される
    await expect(page.locator("ol span", { hasText: "進行中" }).first()).toBeVisible();
  });

  test("viewer cannot register outcomes", async ({ page }) => {
    await signIn(page, "viewer@example.com");
    await page.goto("/organizations/development-organization/outcomes");
    await expect(page.getByRole("heading", { name: /成果台帳/ })).toBeVisible();
    await expect(page.getByRole("button", { name: "登録する" })).toHaveCount(0);
  });

  test("rejects completion date before start date on edit", async ({ page }) => {
    const title = uniqueName("E2E日付検証");
    await signIn(page, "editor@example.com");
    await page.goto("/organizations/development-organization/outcomes");
    await page.getByLabel("タイトル").fill(title);
    await page.getByLabel("種類").selectOption("KNOWLEDGE");
    await page.getByRole("button", { name: "登録する" }).click();
    await expect(page.getByText("成果を登録しました。")).toBeVisible();

    await page
      .getByRole("row")
      .filter({ hasText: title })
      .getByRole("link", { name: "詳細" })
      .click();
    // ハイドレーションの再描画でfillが消えることがあるため、両方の値が同時に入るまでリトライする
    const startInput = page.locator('input[name="startedOn"]');
    const endInput = page.locator('input[name="completedOn"]');
    await expect(async () => {
      await startInput.fill("2026-06-01");
      await endInput.fill("2026-05-01");
      expect(await startInput.inputValue()).toBe("2026-06-01");
      expect(await endInput.inputValue()).toBe("2026-05-01");
    }).toPass();
    await page.getByRole("button", { name: "更新する" }).click();
    await expect(page.getByText("完了日は開始日以降にしてください。")).toBeVisible();
  });

  test("editor inactivates an outcome and it stays in the list", async ({ page }) => {
    const title = uniqueName("E2E無効化");
    await signIn(page, "editor@example.com");
    await page.goto("/organizations/development-organization/outcomes");
    await page.getByLabel("タイトル").fill(title);
    await page.getByLabel("種類").selectOption("ORG_CONTRIBUTION");
    await page.getByRole("button", { name: "登録する" }).click();
    await expect(page.getByText("成果を登録しました。")).toBeVisible();

    await page
      .getByRole("row")
      .filter({ hasText: title })
      .getByRole("link", { name: "詳細" })
      .click();
    await page.getByRole("button", { name: "無効化する" }).click();
    await expect(page.getByText("成果を無効化しました。")).toBeVisible();
    // 無効化しても一覧に残る
    await expect(
      page.getByRole("row").filter({ hasText: title }).getByText("（無効）"),
    ).toBeVisible();
  });
});
