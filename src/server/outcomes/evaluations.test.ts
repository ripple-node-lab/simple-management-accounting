import { describe, expect, it } from "vitest";
import { quarterKeyOf } from "@/server/outcomes/evaluations";

describe("quarterKeyOf", () => {
  it("groups months into calendar quarters", () => {
    expect(quarterKeyOf(new Date("2026-01-15T00:00:00Z"))).toBe("2026Q1");
    expect(quarterKeyOf(new Date("2026-03-31T00:00:00Z"))).toBe("2026Q1");
    expect(quarterKeyOf(new Date("2026-04-01T00:00:00Z"))).toBe("2026Q2");
    expect(quarterKeyOf(new Date("2026-06-15T00:00:00Z"))).toBe("2026Q2");
    expect(quarterKeyOf(new Date("2026-07-01T00:00:00Z"))).toBe("2026Q3");
    expect(quarterKeyOf(new Date("2026-12-31T00:00:00Z"))).toBe("2026Q4");
  });
});
