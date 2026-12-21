import { expect, test, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function signIn(page: Page, email: string): Promise<void> {
  await page.goto("/signin");
  await page.getByLabel("メールアドレス").fill(email);
  await page.getByLabel("パスワード").fill("development-only-password");
  await page.getByRole("button", { name: "開発用アカウントでログイン" }).click();
  await expect(page).toHaveURL("/");
}

test.describe("利益相反の自動検出", () => {
  test("相互評価のデータがあると信用イベント画面に参考情報が表示される", async ({ page }) => {
    const runId = `e2econflict-${Date.now().toString(36)}`;
    const owner = await prisma.user.findUniqueOrThrow({ where: { email: "owner@example.com" } });
    const editor = await prisma.user.findUniqueOrThrow({ where: { email: "editor@example.com" } });
    const organizationId = "development-organization";
    const input = (subjectUserId: string, evaluatorId: string) => ({
      organizationId,
      subjectUserId,
      evaluatorId,
      evaluatorKind: "THIRD_PARTY" as const,
      category: "EXECUTION" as const,
      rationale: runId,
      certainty: "MEDIUM" as const,
      occurredOn: new Date("2026-06-15"),
    });
    await prisma.trustEvent.createMany({
      data: [input(owner.id, editor.id), input(editor.id, owner.id)],
    });
    try {
      await signIn(page, "viewer@example.com");
      await page.goto("/organizations/development-organization/trust");
      await expect(page.getByText("利益相反の可能性（自動検出）")).toBeVisible();
      await expect(page.getByText("相互評価").first()).toBeVisible();
      await expect(page.getByText("記録の非表示やペナルティには利用されず")).toBeVisible();
    } finally {
      await prisma.trustEvent.deleteMany({ where: { organizationId, rationale: runId } });
    }
  });
});
