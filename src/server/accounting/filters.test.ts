import { describe, expect, it } from "vitest";
import { buildTransactionWhere } from "./filters";

describe("buildTransactionWhere", () => {
  it("builds exact filters for drilldowns", () => {
    expect(
      buildTransactionWhere("org-1", {
        q: "電車",
        type: "EXPENSE",
        categoryId: "category-1",
        from: "2026-12-01",
        to: "2026-12-31",
      }),
    ).toEqual({
      organizationId: "org-1",
      description: { contains: "電車", mode: "insensitive" },
      type: "EXPENSE",
      categoryId: "category-1",
      occurredOn: {
        gte: new Date("2026-12-01T00:00:00.000Z"),
        lte: new Date("2026-12-31T00:00:00.000Z"),
      },
    });
  });

  it("supports uncategorized rows", () => {
    expect(buildTransactionWhere("org-1", { categoryId: "uncategorized" })).toMatchObject({
      categoryId: null,
    });
  });

  it.each([[{ from: "2026-02-30" }], [{ to: "20/12/2026" }], [{ type: "OTHER" }]])(
    "ignores invalid filter %j",
    (filters) => {
      expect(buildTransactionWhere("org-1", filters)).toEqual({ organizationId: "org-1" });
    },
  );
});

describe("buildTransactionWhere management unit filters", () => {
  it("filters by department and project ids including allocation rows", () => {
    const where = buildTransactionWhere("org-1", {
      departmentId: "dept-1",
      projectId: "proj-1",
    });

    // 直接指定または配賦行のいずれかに一致するOR条件になる
    expect(where.AND).toEqual([
      {
        OR: [{ departmentId: "dept-1" }, { allocations: { some: { departmentId: "dept-1" } } }],
      },
      {
        OR: [{ projectId: "proj-1" }, { allocations: { some: { projectId: "proj-1" } } }],
      },
    ]);
  });

  it("filters unassigned department and project with sentinel values", () => {
    const where = buildTransactionWhere("org-1", {
      departmentId: "unassigned",
      projectId: "unassigned",
    });

    expect(where.departmentId).toBeNull();
    expect(where.projectId).toBeNull();
  });

  it("ignores empty department and project filters", () => {
    const where = buildTransactionWhere("org-1", { departmentId: "", projectId: "" });

    expect(where.departmentId).toBeUndefined();
    expect(where.projectId).toBeUndefined();
  });
});
