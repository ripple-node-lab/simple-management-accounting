import { describe, expect, it } from "vitest";
import { normalizeDepartmentInput, normalizeProjectInput } from "./validation";

describe("normalizeDepartmentInput", () => {
  it("normalizes a valid department", () => {
    expect(normalizeDepartmentInput({ name: " 営業部 ", sortOrder: "10" })).toEqual({
      name: "営業部",
      sortOrder: 10,
      isActive: true,
    });
  });

  it.each([
    [{ name: "" }, "INVALID_NAME"],
    [{ name: "   " }, "INVALID_NAME"],
    [{ name: "あ".repeat(51) }, "NAME_TOO_LONG"],
    [{ name: "営業部", sortOrder: "abc" }, "INVALID_SORT_ORDER"],
    [{ name: "営業部", sortOrder: "-1" }, "INVALID_SORT_ORDER"],
    [{ name: "営業部", sortOrder: "10000" }, "INVALID_SORT_ORDER"],
  ])("rejects invalid input %o", (input, code) => {
    expect(() => normalizeDepartmentInput(input)).toThrowError(expect.objectContaining({ code }));
  });

  it("collapses whitespace in names", () => {
    expect(normalizeDepartmentInput({ name: "営業　 部" }).name).toBe("営業 部");
  });
});

describe("normalizeProjectInput", () => {
  it("normalizes a full project", () => {
    const result = normalizeProjectInput({
      name: "新サービス開発",
      description: "説明文",
      startOn: "2026-04-01",
      endOn: "2027-03-31",
      sortOrder: "5",
    });

    expect(result.name).toBe("新サービス開発");
    expect(result.description).toBe("説明文");
    expect(result.startOn?.toISOString()).toBe("2026-04-01T00:00:00.000Z");
    expect(result.endOn?.toISOString()).toBe("2027-03-31T00:00:00.000Z");
    expect(result.sortOrder).toBe(5);
    expect(result.isActive).toBe(true);
  });

  it("accepts empty optional fields as null", () => {
    const result = normalizeProjectInput({ name: "プロジェクト" });

    expect(result.description).toBeNull();
    expect(result.startOn).toBeNull();
    expect(result.endOn).toBeNull();
  });

  it.each([
    [{ name: "x", startOn: "2026-05-01", endOn: "2026-04-01" }, "INVALID_PERIOD"],
    [{ name: "x", startOn: "not-a-date" }, "INVALID_DATE"],
    [{ name: "x", endOn: "2026-02-30" }, "INVALID_DATE"],
    [{ name: "x", description: "あ".repeat(201) }, "DESCRIPTION_TOO_LONG"],
    [{ name: "" }, "INVALID_NAME"],
  ])("rejects invalid input %o", (input, code) => {
    expect(() => normalizeProjectInput(input)).toThrowError(expect.objectContaining({ code }));
  });

  it("accepts same-day start and end", () => {
    const result = normalizeProjectInput({
      name: "x",
      startOn: "2026-04-01",
      endOn: "2026-04-01",
    });

    expect(result.startOn?.getTime()).toBe(result.endOn?.getTime());
  });
});
