import { expect, test, type Page } from "@playwright/test";

async function signIn(page: Page, email: string): Promise<void> {
  await page.goto("/signin");
  await page.getByLabel("メールアドレス").fill(email);
  await page.getByLabel("パスワード").fill("development-only-password");
  await page.getByRole("button", { name: "開発用アカウントでログイン" }).click();
  await expect(page).toHaveURL("/");
}

test.describe("trust events", () => {
  test("editor records self evaluation marked as 自己評価", async ({ page }) => {
    await signIn(page, "editor@example.com");
    await page.goto("/organizations/development-organization/trust");

    // 対象メンバーで自分を明示的に選択（初期値は先頭メンバーとは限らない）
    const subjectSelect = page.locator('select[name="subjectUserId"]');
    const options = subjectSelect.locator("option");
    const count = await options.count();
    for (let i = 0; i < count; i += 1) {
      const text = await options.nth(i).textContent();
      if (text?.includes("（自分）")) {
        const value = await options.nth(i).getAttribute("value");
        await subjectSelect.selectOption(value!);
        break;
      }
    }
    await page.locator('select[name="category"]').selectOption("EXECUTION");
    await page.locator('select[name="certainty"]').selectOption("HIGH");
    await expect(async () => {
      await page.locator('input[name="occurredOn"]').fill("2026-06-15");
      expect(await page.locator('input[name="occurredOn"]').inputValue()).toBe("2026-06-15");
    }).toPass();
    await page
      .locator('textarea[name="rationale"]')
      .fill(`E2E記録-${Date.now().toString(36)} 納期どおり交付`);
    await page.getByRole("button", { name: "記録する" }).click();
    await expect(page.getByText("信用イベントを記録しました。")).toBeVisible();
    // デフォルト選択はログインユーザー自身（最初のメンバーではない場合はselectで自分を選ぶ）
    await expect(page.locator("ul").getByText("自己評価").first()).toBeVisible();
    await expect(page.getByText("実行").first()).toBeVisible();
  });

  test("editor records third-party evaluation for another member", async ({ page }) => {
    await signIn(page, "editor@example.com");
    await page.goto("/organizations/development-organization/trust");

    // 自分以外のメンバーを選択
    const select = page.locator('select[name="subjectUserId"]');
    const options = await select.locator("option").all();
    let otherValue: string | null = null;
    for (const option of options) {
      const text = await option.textContent();
      if (!text?.includes("（自分）")) {
        otherValue = await option.getAttribute("value");
        break;
      }
    }
    expect(otherValue).toBeTruthy();
    await select.selectOption(otherValue!);
    await page.locator('select[name="category"]').selectOption("COOPERATION");
    await expect(async () => {
      await page.locator('input[name="occurredOn"]').fill("2026-06-20");
      expect(await page.locator('input[name="occurredOn"]').inputValue()).toBe("2026-06-20");
    }).toPass();
    await page
      .locator('textarea[name="rationale"]')
      .fill(`E2E第三者-${Date.now().toString(36)} レビュー協力`);
    await page.getByRole("button", { name: "記録する" }).click();
    await expect(page.getByText("信用イベントを記録しました。")).toBeVisible();
    await expect(page.locator("ul").getByText("第三者評価").first()).toBeVisible();
  });

  test("viewer sees events but cannot record", async ({ page }) => {
    await signIn(page, "viewer@example.com");
    await page.goto("/organizations/development-organization/trust");
    await expect(page.getByRole("heading", { name: "記録一覧" })).toBeVisible();
    await expect(page.getByRole("button", { name: "記録する" })).toHaveCount(0);
    // 投票・採決機能がないことの確認（ページに投票UIが存在しない）
    await expect(page.getByRole("button", { name: /投票/ })).toHaveCount(0);
  });

  test("recorder can delete own event", async ({ page }) => {
    await signIn(page, "editor@example.com");
    await page.goto("/organizations/development-organization/trust");

    await expect(async () => {
      await page.locator('input[name="occurredOn"]').fill("2026-06-25");
      expect(await page.locator('input[name="occurredOn"]').inputValue()).toBe("2026-06-25");
    }).toPass();
    await page.locator('textarea[name="rationale"]').fill(`E2E削除-${Date.now().toString(36)}`);
    await page.getByRole("button", { name: "記録する" }).click();
    await expect(page.getByText("信用イベントを記録しました。")).toBeVisible();

    await page
      .getByRole("button", { name: /信用イベント「EXECUTION 2026-06-25」を削除/ })
      .first()
      .click();
    await expect(page.getByText("信用イベントを削除しました。")).toBeVisible();
  });
});
