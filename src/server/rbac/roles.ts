export const roles = ["VIEWER", "EDITOR", "ADMIN", "OWNER"] as const;
export type Role = (typeof roles)[number];

const roleRank = new Map<Role, number>(roles.map((role, index) => [role, index]));

export function isRole(value: string): value is Role {
  return roleRank.has(value as Role);
}

export function hasMinimumRole(role: Role, minimumRole: Role): boolean {
  return (roleRank.get(role) ?? -1) >= (roleRank.get(minimumRole) ?? Number.MAX_SAFE_INTEGER);
}

export function parseRole(value: string): Role {
  if (!isRole(value)) {
    throw new Error(`Unknown role: ${value}`);
  }

  return value;
}
