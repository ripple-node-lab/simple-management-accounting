import { buildTransactionWhere } from "@/server/accounting/filters";
import {
  AuthenticationRequiredError,
  requireOrganizationSession,
} from "@/server/auth/organization";
import { prisma } from "@/server/db/prisma";
import { transactionsToCsv } from "@/server/reporting/export";
import { OrganizationAccessError } from "@/server/rbac";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ organizationId: string }> },
): Promise<Response> {
  const { organizationId } = await params;
  try {
    await requireOrganizationSession(organizationId);
  } catch (error) {
    if (error instanceof AuthenticationRequiredError) {
      return new Response("Authentication is required", { status: 401 });
    }
    if (error instanceof OrganizationAccessError) {
      return new Response("Forbidden", { status: 403 });
    }
    throw error;
  }

  const url = new URL(request.url);
  const where = buildTransactionWhere(organizationId, {
    q: url.searchParams.get("q") ?? "",
    type: url.searchParams.get("type") ?? "",
    categoryId: url.searchParams.get("categoryId") ?? "",
    departmentId: url.searchParams.get("departmentId") ?? "",
    projectId: url.searchParams.get("projectId") ?? "",
    from: url.searchParams.get("from") ?? "",
    to: url.searchParams.get("to") ?? "",
  });
  const transactions = await prisma.transaction.findMany({
    where,
    include: { category: true, department: true, project: true },
    orderBy: [{ occurredOn: "desc" }, { createdAt: "desc" }, { id: "asc" }],
  });
  const safeOrganizationId = organizationId.replace(/[^A-Za-z0-9._-]/g, "_");
  const filename = `transactions-${safeOrganizationId}.csv`;

  return new Response(`\uFEFF${transactionsToCsv(transactions)}`, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${filename}"`,
      "cache-control": "no-store",
    },
  });
}
