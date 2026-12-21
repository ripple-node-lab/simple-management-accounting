import { describe, expect, it } from "vitest";
import { applyDataScope, describePayloadCategories } from "@/server/ai/scope";
import { hashPayload } from "@/server/ai/client";

describe("applyDataScope", () => {
  const payload = {
    aggregates: { totalAmount: "120000", count: 5, categoryNames: ["売上"] },
    freeText: { memo: "大口顧客A社との契約", memberName: "山田" },
  };

  it("MINIMAL strips all freeText fields", () => {
    const result = applyDataScope("MINIMAL", payload);
    expect(result).toEqual({ totalAmount: "120000", count: 5, categoryNames: ["売上"] });
    expect(JSON.stringify(result)).not.toContain("大口顧客");
    expect(JSON.stringify(result)).not.toContain("山田");
  });

  it("STANDARD includes freeText fields", () => {
    const result = applyDataScope("STANDARD", payload);
    expect(result.memo).toBe("大口顧客A社との契約");
    expect(result.totalAmount).toBe("120000");
  });

  it("MINIMAL keeps empty object when only freeText given", () => {
    expect(applyDataScope("MINIMAL", { freeText: { memo: "x" } })).toEqual({});
  });

  it("handles missing sections", () => {
    expect(applyDataScope("MINIMAL", {})).toEqual({});
    expect(applyDataScope("STANDARD", {})).toEqual({});
  });
});

describe("describePayloadCategories", () => {
  it("lists aggregate keys sorted and notes freeText exclusion in MINIMAL", () => {
    const categories = describePayloadCategories("MINIMAL", {
      aggregates: { count: 1, amount: "100" },
      freeText: { memo: "x" },
    });
    expect(categories).toEqual(["aggregates:amount,count", "freeText:excluded-by-scope"]);
  });

  it("lists freeText keys in STANDARD", () => {
    const categories = describePayloadCategories("STANDARD", {
      aggregates: { count: 1 },
      freeText: { memo: "x", title: "y" },
    });
    expect(categories).toEqual(["aggregates:count", "freeText:memo,title"]);
  });

  it("omits empty sections", () => {
    expect(describePayloadCategories("MINIMAL", {})).toEqual([]);
  });
});

describe("hashPayload", () => {
  it("is stable for identical input and differs for different input", () => {
    const a = hashPayload({ feature: "x", payload: { b: 1, a: 2 } });
    expect(hashPayload({ feature: "x", payload: { b: 1, a: 2 } })).toBe(a);
    expect(hashPayload({ feature: "x", payload: { a: 3 } })).not.toBe(a);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
  });
});
