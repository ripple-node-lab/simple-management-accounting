"use server";

import { redirect } from "next/navigation";
import { requireOrganizationSession } from "@/server/auth/organization";
import {
  createCategory,
  createTransaction,
  deleteTransaction,
  updateCategory,
  updateTransaction,
} from "@/server/accounting/service";
import { AccountingInputError } from "@/server/accounting/validation";
import {
  createDepartment,
  createProject,
  updateDepartment,
  updateProject,
} from "@/server/management-units/service";
import { OrganizationAccessError } from "@/server/rbac";

function requiredValue(formData: FormData, key: string): string {
  const value = formData.get(key);
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`Missing form value: ${key}`);
  }

  return value.trim();
}

function optionalValue(formData: FormData, key: string): string | null {
  const value = formData.get(key);
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function rawValue(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

function withMessage(path: string, key: "error" | "success", message: string): never {
  redirect(`${path}?${key}=${encodeURIComponent(message)}`);
}

function handleActionError(error: unknown, path: string): never {
  if (error instanceof AccountingInputError) {
    withMessage(path, "error", error.message);
  }
  if (error instanceof OrganizationAccessError) {
    withMessage(path, "error", "この操作を実行する権限がありません。");
  }

  throw error;
}

async function requireUserId(organizationId: string): Promise<string> {
  const { session } = await requireOrganizationSession(organizationId);
  return session.user.id;
}

export async function createCategoryAction(formData: FormData): Promise<void> {
  const organizationId = requiredValue(formData, "organizationId");
  const path = `/organizations/${organizationId}/categories`;
  const userId = await requireUserId(organizationId);

  try {
    await createCategory(userId, organizationId, {
      name: requiredValue(formData, "name"),
      type: requiredValue(formData, "type"),
      sortOrder: optionalValue(formData, "sortOrder"),
    });
  } catch (error) {
    handleActionError(error, path);
  }

  withMessage(path, "success", "分類を登録しました。");
}

export async function updateCategoryAction(formData: FormData): Promise<void> {
  const organizationId = requiredValue(formData, "organizationId");
  const categoryId = requiredValue(formData, "categoryId");
  const path = `/organizations/${organizationId}/categories/${categoryId}/edit`;
  const userId = await requireUserId(organizationId);

  try {
    await updateCategory(userId, organizationId, categoryId, {
      name: requiredValue(formData, "name"),
      type: requiredValue(formData, "type"),
      sortOrder: optionalValue(formData, "sortOrder"),
      isActive: formData.get("isActive") === "on",
    });
  } catch (error) {
    handleActionError(error, path);
  }

  redirect(
    `/organizations/${organizationId}/categories?success=${encodeURIComponent("分類を更新しました。")}`,
  );
}

function transactionInput(formData: FormData) {
  return {
    type: requiredValue(formData, "type"),
    occurredOn: requiredValue(formData, "occurredOn"),
    amount: requiredValue(formData, "amount"),
    categoryId: optionalValue(formData, "categoryId"),
    departmentId: optionalValue(formData, "departmentId"),
    projectId: optionalValue(formData, "projectId"),
    currency: optionalValue(formData, "currency"),
    description: optionalValue(formData, "description"),
  };
}

export async function createTransactionAction(formData: FormData): Promise<void> {
  const organizationId = requiredValue(formData, "organizationId");
  const path = `/organizations/${organizationId}/transactions`;
  const userId = await requireUserId(organizationId);

  try {
    await createTransaction(userId, organizationId, transactionInput(formData));
  } catch (error) {
    handleActionError(error, path);
  }

  withMessage(path, "success", "明細を登録しました。");
}

export async function updateTransactionAction(formData: FormData): Promise<void> {
  const organizationId = requiredValue(formData, "organizationId");
  const transactionId = requiredValue(formData, "transactionId");
  const path = `/organizations/${organizationId}/transactions/${transactionId}/edit`;
  const userId = await requireUserId(organizationId);

  try {
    await updateTransaction(userId, organizationId, transactionId, transactionInput(formData));
  } catch (error) {
    handleActionError(error, path);
  }

  redirect(
    `/organizations/${organizationId}/transactions?success=${encodeURIComponent("明細を更新しました。")}`,
  );
}

export async function deleteTransactionAction(formData: FormData): Promise<void> {
  const organizationId = requiredValue(formData, "organizationId");
  const transactionId = requiredValue(formData, "transactionId");
  const path = `/organizations/${organizationId}/transactions/${transactionId}/edit`;
  const userId = await requireUserId(organizationId);

  try {
    await deleteTransaction(userId, organizationId, transactionId);
  } catch (error) {
    handleActionError(error, path);
  }

  redirect(
    `/organizations/${organizationId}/transactions?success=${encodeURIComponent("明細を削除しました。")}`,
  );
}

export async function createDepartmentAction(formData: FormData): Promise<void> {
  const organizationId = requiredValue(formData, "organizationId");
  const path = `/organizations/${organizationId}/departments`;
  const userId = await requireUserId(organizationId);

  try {
    await createDepartment(userId, organizationId, {
      name: rawValue(formData, "name"),
      sortOrder: optionalValue(formData, "sortOrder"),
    });
  } catch (error) {
    handleActionError(error, path);
  }

  withMessage(path, "success", "部門を登録しました。");
}

export async function updateDepartmentAction(formData: FormData): Promise<void> {
  const organizationId = requiredValue(formData, "organizationId");
  const departmentId = requiredValue(formData, "departmentId");
  const path = `/organizations/${organizationId}/departments/${departmentId}/edit`;
  const userId = await requireUserId(organizationId);

  try {
    await updateDepartment(userId, organizationId, departmentId, {
      name: rawValue(formData, "name"),
      sortOrder: optionalValue(formData, "sortOrder"),
      isActive: formData.get("isActive") === "on",
    });
  } catch (error) {
    handleActionError(error, path);
  }

  redirect(
    `/organizations/${organizationId}/departments?success=${encodeURIComponent("部門を更新しました。")}`,
  );
}

export async function createProjectAction(formData: FormData): Promise<void> {
  const organizationId = requiredValue(formData, "organizationId");
  const path = `/organizations/${organizationId}/projects`;
  const userId = await requireUserId(organizationId);

  try {
    await createProject(userId, organizationId, {
      name: rawValue(formData, "name"),
      description: optionalValue(formData, "description"),
      startOn: optionalValue(formData, "startOn"),
      endOn: optionalValue(formData, "endOn"),
      sortOrder: optionalValue(formData, "sortOrder"),
    });
  } catch (error) {
    handleActionError(error, path);
  }

  withMessage(path, "success", "プロジェクトを登録しました。");
}

export async function updateProjectAction(formData: FormData): Promise<void> {
  const organizationId = requiredValue(formData, "organizationId");
  const projectId = requiredValue(formData, "projectId");
  const path = `/organizations/${organizationId}/projects/${projectId}/edit`;
  const userId = await requireUserId(organizationId);

  try {
    await updateProject(userId, organizationId, projectId, {
      name: rawValue(formData, "name"),
      description: optionalValue(formData, "description"),
      startOn: optionalValue(formData, "startOn"),
      endOn: optionalValue(formData, "endOn"),
      sortOrder: optionalValue(formData, "sortOrder"),
      isActive: formData.get("isActive") === "on",
    });
  } catch (error) {
    handleActionError(error, path);
  }

  redirect(
    `/organizations/${organizationId}/projects?success=${encodeURIComponent("プロジェクトを更新しました。")}`,
  );
}
