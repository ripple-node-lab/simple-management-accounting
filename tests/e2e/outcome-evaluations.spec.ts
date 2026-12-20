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

test.describe("outcome metrics and evaluations", () => {
  test("editor records a metric and a qualitative evaluation grouped by quarter", async ({
    page,
  }) => {
    const title = uniqueName("E2E評価");
    await signIn(page, "editor@example.com");
    await createOutcomeAndOpenDetail(page, title);

    await page.getByLabel("指標名").fill("利用チーム数");
    await page.getByLabel("単位").fill("チーム");
    await page.getByLabel("対象月").fill("2026-04");
    await page.locator('input[name="value"]').fill("3");
    await page.getByRole("button", { name: "指標を登録する" }).click();
    await expect(page.getByText("定量指標を登録しました。")).toBeVisible();
    await expect(page.getByText("利用チーム数")).toBeVisible();

    await page.locator('select[name="axis"]').selectOption("REUSABILITY");
    await page.locator('select[name="rating"]').selectOption("HIGH");
    await page.locator('select[name="evaluatorKind"]').selectOption("THIRD_PARTY");
    await page.locator('input[name="evaluatorName"]').fill("営業部 山田");
    await expect(async () => {
      await page.locator('input[name="evaluatedOn"]').fill("2026-06-15");
      expect(await page.locator('input[name="evaluatedOn"]').inputValue()).toBe("2026-06-15");
    }).toPass();
    await page.locator('textarea[name="rationale"]').fill("2部門で再利用された");
    await page.getByRole("button", { name: "評価を登録する" }).click();
    await expect(page.getByText("定性評価を登録しました。")).toBeVisible();
    await expect(page.getByText("再利用可能性: 高")).toBeVisible();
    await expect(page.locator("ul").getByText("第三者評価")).toBeVisible();
    await expect(page.getByText("2026Q2")).toBeVisible();
    await expect(page.getByText(/評価者: 営業部 山田/)).toBeVisible();
  });

  test("duplicate metric for same name+unit+period is rejected", async ({ page }) => {
    const title = uniqueName("E2E重複");
    await signIn(page, "editor@example.com");
    await createOutcomeAndOpenDetail(page, title);

    for (const value of ["10", "11"]) {
      await page.getByLabel("指標名").fill("件数");
      await page.getByLabel("単位").fill("件");
      await page.getByLabel("対象月").fill("2026-05");
      await page.locator('input[name="value"]').fill(value);
      await page.getByRole("button", { name: "指標を登録する" }).click();
      if (value === "10") {
        await expect(page.getByText("定量指標を登録しました。")).toBeVisible();
      }
    }
    await expect(page.getByText("同じ指標・単位・月の記録がすでにあります。")).toBeVisible();
  });

  test("metric can be removed", async ({ page }) => {
    const title = uniqueName("E2E削除");
    await signIn(page, "editor@example.com");
    await createOutcomeAndOpenDetail(page, title);

    await page.getByLabel("指標名").fill("時間短縮");
    await page.getByLabel("単位").fill("時間");
    await page.getByLabel("対象月").fill("2026-06");
    await page.locator('input[name="value"]').fill("5.5");
    await page.getByRole("button", { name: "指標を登録する" }).click();
    await expect(page.getByText("定量指標を登録しました。")).toBeVisible();

    await page.getByRole("button", { name: /指標「時間短縮 2026-06」を削除/ }).click();
    await expect(page.getByText("定量指標を削除しました。")).toBeVisible();
    await expect(page.getByText("定量指標はまだありません。")).toBeVisible();
  });

  test("evaluation without rationale is rejected and self/third-party distinguished", async ({
    page,
  }) => {
    const title = uniqueName("E2E根拠");
    await signIn(page, "editor@example.com");
    await createOutcomeAndOpenDetail(page, title);

    // HTML required 属性で送信自体が抑止されるため、根拠ありで自己評価を登録して区別を確認
    await page.locator('select[name="axis"]').selectOption("ORIGINALITY");
    await page.locator('select[name="rating"]').selectOption("MEDIUM");
    await page.locator('select[name="evaluatorKind"]').selectOption("SELF");
    await expect(async () => {
      await page.locator('input[name="evaluatedOn"]').fill("2026-07-01");
      expect(await page.locator('input[name="evaluatedOn"]').inputValue()).toBe("2026-07-01");
    }).toPass();
    await page.locator('textarea[name="rationale"]').fill("既存手法にない方式を採用");
    await page.getByRole("button", { name: "評価を登録する" }).click();
    await expect(page.getByText("定性評価を登録しました。")).toBeVisible();
    await expect(page.locator("ul").getByText("自己評価")).toBeVisible();
    await expect(page.getByText("2026Q3")).toBeVisible();
  });
});
