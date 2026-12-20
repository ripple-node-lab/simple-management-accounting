"use server";

import { redirect } from "next/navigation";
import { requireOrganizationSession } from "@/server/auth/organization";
import { saveTransactionAllocations, type AllocationInput } from "@/server/allocations/service";
import { AccountingInputError } from "@/server/accounting/validation";
import { OrganizationAccessError } from "@/server/rbac";

function rawValue(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

function withMessage(path: string, key: "error" | "success", message: string): never {
  redirect(`${path}?${key}=${encodeURIComponent(message)}`);
}

export async function saveTransactionAllocationsAction(formData: FormData): Promise<void> {
  const organizationId = rawValue(formData, "organizationId");
  const transactionId = rawValue(formData, "transactionId");
  const basePath = `/organizations/${organizationId}/transactions/${transactionId}/edit`;
  try {
    const { session } = await requireOrganizationSession(organizationId);
    const userId = session.user.id;
    const inputs: AllocationInput[] = [];
    for (let index = 0; index < 8; index += 1) {
      const departmentId = rawValue(formData, `alloc.${index}.departmentId`) || null;
      const projectId = rawValue(formData, `alloc.${index}.projectId`) || null;
      const amount = rawValue(formData, `alloc.${index}.amount`).trim();
      if (!departmentId && !projectId && !amount) {
        continue;
      }
      inputs.push({ departmentId, projectId, amount });
    }
    const result = await saveTransactionAllocations(userId, organizationId, transactionId, inputs);
    withMessage(
      basePath,
      "success",
      `配賦を${result.savedCount}行保存しました。未配賦額は残り${result.unallocated.toString()}です。`,
    );
  } catch (error) {
    if (error instanceof AccountingInputError) {
      withMessage(basePath, "error", error.message);
    }
    if (error instanceof OrganizationAccessError) {
      withMessage(basePath, "error", "この操作を実行する権限がありません。");
    }
    throw error;
  }
}
