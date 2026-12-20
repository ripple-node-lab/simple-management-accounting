import { Prisma } from "@prisma/client";
import type { Department, Project } from "@prisma/client";
import { recordAuditEvent } from "@/server/audit";
import { prisma } from "@/server/db/prisma";
import { requireOrganizationAccess } from "@/server/rbac";
import { AccountingInputError, formatDateValue } from "@/server/accounting/validation";
import {
  normalizeDepartmentInput,
  normalizeProjectInput,
  type DepartmentInput,
  type ProjectInput,
} from "@/server/management-units/validation";

function inputError(code: string, message: string): never {
  throw new AccountingInputError(code, message);
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "P2002";
}

function departmentSnapshot(department: Department): Prisma.InputJsonValue {
  return {
    name: department.name,
    sortOrder: department.sortOrder,
    isActive: department.isActive,
  };
}

function projectSnapshot(project: Project): Prisma.InputJsonValue {
  return {
    name: project.name,
    description: project.description,
    startOn: project.startOn ? formatDateValue(project.startOn) : null,
    endOn: project.endOn ? formatDateValue(project.endOn) : null,
    sortOrder: project.sortOrder,
    isActive: project.isActive,
  };
}

type UnitKind = "department" | "project";

const unitLabels: Record<UnitKind, string> = {
  department: "部門",
  project: "プロジェクト",
};

function duplicateError(kind: UnitKind): never {
  inputError(
    kind === "department" ? "DUPLICATE_DEPARTMENT" : "DUPLICATE_PROJECT",
    `同名の${unitLabels[kind]}があります。`,
  );
}

export async function createDepartment(
  userId: string,
  organizationId: string,
  input: DepartmentInput,
): Promise<Department> {
  await requireOrganizationAccess(userId, organizationId, "ADMIN");
  const normalized = normalizeDepartmentInput(input);

  try {
    return await prisma.$transaction(async (tx) => {
      const department = await tx.department.create({
        data: {
          organizationId,
          name: normalized.name,
          sortOrder: normalized.sortOrder,
          isActive: normalized.isActive,
        },
      });

      await recordAuditEvent(
        {
          organizationId,
          actorUserId: userId,
          action: "department.created",
          entityType: "department",
          entityId: department.id,
          metadata: { after: departmentSnapshot(department) },
        },
        tx,
      );

      return department;
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      duplicateError("department");
    }
    throw error;
  }
}

export async function updateDepartment(
  userId: string,
  organizationId: string,
  departmentId: string,
  input: DepartmentInput,
): Promise<Department> {
  await requireOrganizationAccess(userId, organizationId, "ADMIN");
  const normalized = normalizeDepartmentInput(input);

  try {
    return await prisma.$transaction(async (tx) => {
      const existing = await tx.department.findFirst({
        where: { id: departmentId, organizationId },
      });
      if (!existing) {
        inputError("DEPARTMENT_NOT_FOUND", "部門が見つかりません。");
      }

      const department = await tx.department.update({
        where: { id: existing.id },
        data: {
          name: normalized.name,
          sortOrder: normalized.sortOrder,
          isActive: normalized.isActive,
        },
      });
      const action =
        existing.isActive !== department.isActive
          ? department.isActive
            ? "department.activated"
            : "department.deactivated"
          : "department.updated";

      await recordAuditEvent(
        {
          organizationId,
          actorUserId: userId,
          action,
          entityType: "department",
          entityId: department.id,
          metadata: {
            before: departmentSnapshot(existing),
            after: departmentSnapshot(department),
          },
        },
        tx,
      );

      return department;
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      duplicateError("department");
    }
    throw error;
  }
}

export async function createProject(
  userId: string,
  organizationId: string,
  input: ProjectInput,
): Promise<Project> {
  await requireOrganizationAccess(userId, organizationId, "ADMIN");
  const normalized = normalizeProjectInput(input);

  try {
    return await prisma.$transaction(async (tx) => {
      const project = await tx.project.create({
        data: {
          organizationId,
          name: normalized.name,
          description: normalized.description,
          startOn: normalized.startOn,
          endOn: normalized.endOn,
          sortOrder: normalized.sortOrder,
          isActive: normalized.isActive,
        },
      });

      await recordAuditEvent(
        {
          organizationId,
          actorUserId: userId,
          action: "project.created",
          entityType: "project",
          entityId: project.id,
          metadata: { after: projectSnapshot(project) },
        },
        tx,
      );

      return project;
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      duplicateError("project");
    }
    throw error;
  }
}

export async function updateProject(
  userId: string,
  organizationId: string,
  projectId: string,
  input: ProjectInput,
): Promise<Project> {
  await requireOrganizationAccess(userId, organizationId, "ADMIN");
  const normalized = normalizeProjectInput(input);

  try {
    return await prisma.$transaction(async (tx) => {
      const existing = await tx.project.findFirst({
        where: { id: projectId, organizationId },
      });
      if (!existing) {
        inputError("PROJECT_NOT_FOUND", "プロジェクトが見つかりません。");
      }

      const project = await tx.project.update({
        where: { id: existing.id },
        data: {
          name: normalized.name,
          description: normalized.description,
          startOn: normalized.startOn,
          endOn: normalized.endOn,
          sortOrder: normalized.sortOrder,
          isActive: normalized.isActive,
        },
      });
      const action =
        existing.isActive !== project.isActive
          ? project.isActive
            ? "project.activated"
            : "project.deactivated"
          : "project.updated";

      await recordAuditEvent(
        {
          organizationId,
          actorUserId: userId,
          action,
          entityType: "project",
          entityId: project.id,
          metadata: {
            before: projectSnapshot(existing),
            after: projectSnapshot(project),
          },
        },
        tx,
      );

      return project;
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      duplicateError("project");
    }
    throw error;
  }
}

export async function resolveDepartment(
  client: Prisma.TransactionClient,
  organizationId: string,
  departmentId: string | null,
  options: { allowInactive?: boolean } = {},
): Promise<Department | null> {
  if (!departmentId) {
    return null;
  }

  const department = await client.department.findFirst({
    where: { id: departmentId, organizationId },
  });
  if (!department) {
    inputError("DEPARTMENT_NOT_FOUND", "選択された部門が見つかりません。");
  }
  if (!department.isActive && !options.allowInactive) {
    inputError("DEPARTMENT_INACTIVE", "無効化された部門は新しく割り当てられません。");
  }

  return department;
}

export async function resolveProject(
  client: Prisma.TransactionClient,
  organizationId: string,
  projectId: string | null,
  options: { allowInactive?: boolean } = {},
): Promise<Project | null> {
  if (!projectId) {
    return null;
  }

  const project = await client.project.findFirst({
    where: { id: projectId, organizationId },
  });
  if (!project) {
    inputError("PROJECT_NOT_FOUND", "選択されたプロジェクトが見つかりません。");
  }
  if (!project.isActive && !options.allowInactive) {
    inputError("PROJECT_INACTIVE", "無効化されたプロジェクトは新しく割り当てられません。");
  }

  return project;
}
