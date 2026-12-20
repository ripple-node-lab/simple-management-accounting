import { describe, expect, it } from "vitest";
import { hasMinimumRole, isRole, parseRole, roles } from "./roles";

describe("roles", () => {
  it("orders roles from least to most privileged", () => {
    expect(roles).toEqual(["VIEWER", "EDITOR", "ADMIN", "OWNER"]);
  });

  it.each([
    ["OWNER", "VIEWER", true],
    ["OWNER", "OWNER", true],
    ["ADMIN", "EDITOR", true],
    ["EDITOR", "EDITOR", true],
    ["EDITOR", "ADMIN", false],
    ["VIEWER", "EDITOR", false],
    ["VIEWER", "OWNER", false],
  ] as const)("hasMinimumRole(%s, %s) is %s", (role, minimum, expected) => {
    expect(hasMinimumRole(role, minimum)).toBe(expected);
  });

  it.each(roles)("accepts role %s", (role) => {
    expect(isRole(role)).toBe(true);
    expect(parseRole(role)).toBe(role);
  });

  it.each(["owner", "", "SUPERUSER"])("rejects invalid role %s", (role) => {
    expect(isRole(role)).toBe(false);
    expect(() => parseRole(role)).toThrow("Unknown role");
  });
});
