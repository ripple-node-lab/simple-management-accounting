import { describe, expect, it } from "vitest";
import { normalizeOutcomeInput, normalizeOutcomeStatus } from "@/server/outcomes/validation";

describe("normalizeOutcomeInput", () => {
  it("accepts a minimal outcome", () => {
    const result = normalizeOutcomeInput({ title: "社内ライブラリ", kind: "SOFTWARE" });
    expect(result.title).toBe("社内ライブラリ");
    expect(result.kind).toBe("SOFTWARE");
    expect(result.originDepartmentId).toBeNull();
    expect(result.startedOn).toBeNull();
  });

  it("rejects empty or blank titles", () => {
    expect(() => normalizeOutcomeInput({ title: "  ", kind: "SOFTWARE" })).toThrowError(
      expect.objectContaining({ code: "INVALID_TITLE" }),
    );
  });

  it("rejects titles over 100 characters", () => {
    expect(() => normalizeOutcomeInput({ title: "あ".repeat(101), kind: "SOFTWARE" })).toThrowError(
      expect.objectContaining({ code: "INVALID_TITLE" }),
    );
  });

  it("rejects unknown kinds", () => {
    expect(() => normalizeOutcomeInput({ title: "x", kind: "MONEY" })).toThrowError(
      expect.objectContaining({ code: "INVALID_KIND" }),
    );
  });

  it("rejects invalid dates", () => {
    expect(() =>
      normalizeOutcomeInput({ title: "x", kind: "SOFTWARE", startedOn: "2026/01/01" }),
    ).toThrowError(expect.objectContaining({ code: "INVALID_DATE" }));
  });

  it("rejects completion before start", () => {
    expect(() =>
      normalizeOutcomeInput({
        title: "x",
        kind: "SOFTWARE",
        startedOn: "2026-06-01",
        completedOn: "2026-05-01",
      }),
    ).toThrowError(expect.objectContaining({ code: "INVALID_DATE_RANGE" }));
  });

  it("normalizes optional fields", () => {
    const result = normalizeOutcomeInput({
      title: "x",
      kind: "KNOWLEDGE",
      description: "  ",
      originDepartmentId: " ",
      startedOn: "2026-04-01",
    });
    expect(result.description).toBeNull();
    expect(result.originDepartmentId).toBeNull();
    expect(result.startedOn?.toISOString().slice(0, 10)).toBe("2026-04-01");
  });
});

describe("normalizeOutcomeStatus", () => {
  it("accepts valid statuses", () => {
    expect(normalizeOutcomeStatus("PROPOSED")).toBe("PROPOSED");
    expect(normalizeOutcomeStatus("REALIZED")).toBe("REALIZED");
  });

  it("rejects invalid statuses", () => {
    expect(() => normalizeOutcomeStatus("DONE")).toThrowError(
      expect.objectContaining({ code: "INVALID_STATUS" }),
    );
  });
});
