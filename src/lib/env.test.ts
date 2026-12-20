import { describe, expect, it } from "vitest";
import { insecureProductionUrls, missingProductionSecrets, parseEnv, validateEnv } from "./env";

describe("env validation", () => {
  it("uses safe development defaults", () => {
    const env = parseEnv({});

    expect(env.NODE_ENV).toBe("development");
    expect(env.APP_URL).toBe("http://localhost:3000");
    expect(env.POSTGRES_DB).toBe("management_accounting");
  });

  it("accepts complete production configuration", () => {
    const env = validateEnv({
      NODE_ENV: "production",
      APP_URL: "https://accounting.example.com",
      DATABASE_URL: "postgresql://app:secret@db.example.com:5432/accounting",
      AUTH_SECRET: "a-secret-value-with-at-least-32-chars",
      AUTH_URL: "https://accounting.example.com/api/auth",
    });

    expect(env.NODE_ENV).toBe("production");
    expect(missingProductionSecrets(env)).toEqual([]);
  });

  it("does not require production secrets outside production", () => {
    expect(() => validateEnv({ NODE_ENV: "development" })).not.toThrow();
    expect(() => validateEnv({ NODE_ENV: "test" })).not.toThrow();
  });

  it.each(["DATABASE_URL", "AUTH_SECRET", "AUTH_URL"])("requires %s in production", (name) => {
    const values: Record<string, string> = {
      NODE_ENV: "production",
      DATABASE_URL: "postgresql://app:secret@db.example.com:5432/accounting",
      AUTH_SECRET: "a-secret-value-with-at-least-32-chars",
      AUTH_URL: "https://accounting.example.com/api/auth",
    };
    delete values[name];

    expect(() => validateEnv(values)).toThrow(name);
  });

  it("rejects malformed URLs", () => {
    expect(() => parseEnv({ APP_URL: "not-a-url" })).toThrow();
    expect(() => parseEnv({ DATABASE_URL: "localhost:5432" })).toThrow();
  });

  it("rejects a short auth secret", () => {
    expect(() => parseEnv({ AUTH_SECRET: "short" })).toThrow();
  });

  it("rejects a whitespace-only auth secret", () => {
    expect(() => parseEnv({ AUTH_SECRET: " ".repeat(40) })).toThrow();
  });

  it("rejects non-HTTP application URLs and non-PostgreSQL database URLs", () => {
    expect(() => parseEnv({ APP_URL: "ftp://example.com" })).toThrow();
    expect(() => parseEnv({ DATABASE_URL: "https://db.example.com" })).toThrow();
  });

  it("requires HTTPS for non-loopback production URLs", () => {
    const values = {
      NODE_ENV: "production",
      APP_URL: "http://accounting.example.com",
      DATABASE_URL: "postgresql://app:secret@db.example.com:5432/accounting",
      AUTH_SECRET: "a-secret-value-with-at-least-32-chars",
      AUTH_URL: "https://accounting.example.com/api/auth",
    };

    expect(() => validateEnv(values)).toThrow("APP_URL");
  });

  it("allows loopback HTTP URLs for local production verification", () => {
    const env = validateEnv({
      NODE_ENV: "production",
      APP_URL: "http://localhost:3000",
      DATABASE_URL: "postgresql://app:secret@db.example.com:5432/accounting",
      AUTH_SECRET: "a-secret-value-with-at-least-32-chars",
      AUTH_URL: "http://127.0.0.1:3000/api/auth",
    });

    expect(insecureProductionUrls(env)).toEqual([]);
  });
});
