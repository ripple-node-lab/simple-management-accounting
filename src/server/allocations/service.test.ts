import { describe, expect, it } from "vitest";
import { expandAllocations } from "@/server/reporting/aggregation";
import { normalizeAllocationInputs } from "@/server/allocations/service";

describe("normalizeAllocationInputs", () => {
  it("accepts rows with a department or project and positive amounts", () => {
    const rows = normalizeAllocationInputs([
      { departmentId: "dept-1", projectId: null, amount: "1000" },
      { departmentId: null, projectId: "proj-1", amount: "500.5" },
      { departmentId: "dept-1", projectId: "proj-1", amount: "100" },
    ]);
    expect(rows).toHaveLength(3);
    expect(rows[1].amount.toString()).toBe("500.5");
  });

  it("rejects rows without any allocation target", () => {
    expect(() =>
      normalizeAllocationInputs([{ departmentId: null, projectId: null, amount: "100" }]),
    ).toThrowError(/部門またはプロジェクト/);
  });

  it("rejects zero and negative amounts", () => {
    expect(() =>
      normalizeAllocationInputs([{ departmentId: "dept-1", projectId: null, amount: "0" }]),
    ).toThrowError(/0より大きい/);
    expect(() =>
      normalizeAllocationInputs([{ departmentId: "dept-1", projectId: null, amount: "-50" }]),
    ).toThrowError();
  });

  it("rejects duplicate department/project pairs", () => {
    expect(() =>
      normalizeAllocationInputs([
        { departmentId: "dept-1", projectId: null, amount: "100" },
        { departmentId: "dept-1", projectId: null, amount: "200" },
      ]),
    ).toThrowError(/重複/);
  });

  it("rejects invalid amount formats", () => {
    expect(() =>
      normalizeAllocationInputs([{ departmentId: "dept-1", projectId: null, amount: "abc" }]),
    ).toThrowError();
    expect(() =>
      normalizeAllocationInputs([{ departmentId: "dept-1", projectId: null, amount: "1.12345" }]),
    ).toThrowError();
  });
});

describe("expandAllocations", () => {
  const base = {
    id: "tx-1",
    type: "EXPENSE" as const,
    amount: "10000",
    departmentId: "dept-direct",
    projectId: null,
  };

  it("passes through transactions without allocations", () => {
    const result = expandAllocations([base], new Map());
    expect(result).toHaveLength(1);
    expect(result[0].departmentId).toBe("dept-direct");
    expect(result[0].amount.toString()).toBe("10000");
  });

  it("splits allocated amounts and drops direct attribution", () => {
    const result = expandAllocations(
      [base],
      new Map([
        [
          "tx-1",
          [
            { transactionId: "tx-1", departmentId: "dept-a", projectId: null, amount: "6000" },
            { transactionId: "tx-1", departmentId: "dept-b", projectId: "proj-1", amount: "4000" },
          ],
        ],
      ]),
    );
    expect(result).toHaveLength(2);
    expect(result.map((row) => row.departmentId)).toEqual(["dept-a", "dept-b"]);
    // 全額配賦なら未割当残額も直接指定の部門（dept-direct）も出ない
    expect(result.some((row) => row.departmentId === "dept-direct")).toBe(false);
    expect(result.some((row) => row.departmentId === null)).toBe(false);
  });

  it("emits the unallocated remainder as unassigned", () => {
    const result = expandAllocations(
      [base],
      new Map([
        [
          "tx-1",
          [{ transactionId: "tx-1", departmentId: "dept-a", projectId: null, amount: "3000" }],
        ],
      ]),
    );
    expect(result).toHaveLength(2);
    const remainder = result.find((row) => row.departmentId === null);
    expect(remainder?.amount.toString()).toBe("7000");
  });

  it("keeps exact decimal arithmetic without floating point error", () => {
    const result = expandAllocations(
      [{ ...base, amount: "0.3" }],
      new Map([
        [
          "tx-1",
          [{ transactionId: "tx-1", departmentId: "dept-a", projectId: null, amount: "0.1" }],
        ],
      ]),
    );
    const remainder = result.find((row) => row.departmentId === null);
    expect(remainder?.amount.toString()).toBe("0.2");
  });

  it("does not emit a zero remainder", () => {
    const result = expandAllocations(
      [base],
      new Map([
        [
          "tx-1",
          [{ transactionId: "tx-1", departmentId: "dept-a", projectId: null, amount: "10000" }],
        ],
      ]),
    );
    expect(result).toHaveLength(1);
  });
});
