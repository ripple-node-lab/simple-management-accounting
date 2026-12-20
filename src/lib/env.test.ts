import { describe, expect, it } from "vitest";
import { insecureProductionUrls, missingProductionSecrets, parseEnv, validateEnv } from "./env";

function productionValues(overrides: Record<string, string> = {}): Record<string, string> {
  return {
    NODE_ENV: "production",
    APP_URL: "https://accounting.example.com",
    DATABASE_URL: "postgresql://app:secret@db.example.com:5432/accounting",
    AUTH_SECRET: "a-secret-value-with-at-least-32-chars",
    AUTH_URL: "https://accounting.example.com/api/auth",
    OIDC_ISSUER: "https://idp.example.com/realms/example",
    OIDC_CLIENT_ID: "management-accounting",
    OIDC_CLIENT_SECRET: "oidc-client-secret",
    ...overrides,
  };
}

describe("env validation", () => {
  it("uses safe development defaults", () => {
    const env = parseEnv({});

    expect(env.NODE_ENV).toBe("development");
    expect(env.APP_URL).toBe("http://localhost:3000");
    expect(env.POSTGRES_DB).toBe("management_accounting");
  });

  it("accepts complete production configuration", () => {
    const env = validateEnv(productionValues());

    expect(env.NODE_ENV).toBe("production");
    expect(missingProductionSecrets(env)).toEqual([]);
  });

  it("does not require production secrets outside production", () => {
    expect(() => validateEnv({ NODE_ENV: "development" })).not.toThrow();
    expect(() => validateEnv({ NODE_ENV: "test" })).not.toThrow();
  });

  it("treats empty optional variables as unset", () => {
    const env = validateEnv({
      NODE_ENV: "development",
      AUTH_SECRET: "",
      AUTH_URL: "",
      OIDC_ISSUER: "",
      OIDC_CLIENT_ID: "",
      OIDC_CLIENT_SECRET: "",
    });

    expect(env.AUTH_SECRET).toBeUndefined();
    expect(env.OIDC_ISSUER).toBeUndefined();
  });

  it.each([
    "DATABASE_URL",
    "AUTH_SECRET",
    "AUTH_URL",
    "OIDC_ISSUER",
    "OIDC_CLIENT_ID",
    "OIDC_CLIENT_SECRET",
  ])("requires %s in production", (name) => {
    const values = productionValues();
    delete values[name];

    expect(() => validateEnv(values)).toThrow(name);
  });

  it("rejects malformed URLs", () => {
    expect(() => parseEnv({ APP_URL: "not-a-url" })).toThrow();
    expect(() => parseEnv({ DATABASE_URL: "localhost:5432" })).toThrow();
    expect(() => parseEnv({ OIDC_ISSUER: "not-a-url" })).toThrow();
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
    expect(() => parseEnv({ OIDC_ISSUER: "ftp://idp.example.com" })).toThrow();
  });

  it("rejects credential login configuration in production", () => {
    expect(() => validateEnv(productionValues({ AUTH_ENABLE_CREDENTIALS: "true" }))).toThrow(
      "AUTH_ENABLE_CREDENTIALS",
    );
  });

  it("allows credential login only for explicitly local production E2E configuration", () => {
    const env = validateEnv({
      NODE_ENV: "production",
      APP_URL: "http://127.0.0.1:3101",
      DATABASE_URL: "postgresql://app:secret@127.0.0.1:5432/accounting",
      AUTH_SECRET: "production-e2e-secret-with-at-least-32-chars",
      AUTH_URL: "http://127.0.0.1:3101/api/auth",
      AUTH_ENABLE_CREDENTIALS: "true",
      AUTH_ALLOW_LOCAL_PRODUCTION_E2E: "true",
    });

    expect(missingProductionSecrets(env)).toEqual([]);
  });

  it.each(["APP_URL", "AUTH_URL", "DATABASE_URL"])(
    "rejects local production E2E credentials when %s is not loopback",
    (name) => {
      const values: Record<string, string> = {
        NODE_ENV: "production",
        APP_URL: "http://127.0.0.1:3101",
        DATABASE_URL: "postgresql://app:secret@127.0.0.1:5432/accounting",
        AUTH_SECRET: "production-e2e-secret-with-at-least-32-chars",
        AUTH_URL: "http://127.0.0.1:3101/api/auth",
        AUTH_ENABLE_CREDENTIALS: "true",
        AUTH_ALLOW_LOCAL_PRODUCTION_E2E: "true",
      };
      if (name === "DATABASE_URL") {
        values[name] = "postgresql://app:secret@db.example.com:5432/accounting";
      } else {
        values[name] =
          name === "APP_URL"
            ? "https://accounting.example.com"
            : "https://accounting.example.com/api/auth";
      }

      expect(() => validateEnv(values)).toThrow(name);
    },
  );

  it("accepts the local E2E flag when credential login remains disabled", () => {
    expect(() =>
      validateEnv(productionValues({ AUTH_ALLOW_LOCAL_PRODUCTION_E2E: "true" })),
    ).not.toThrow();
    expect(() =>
      validateEnv(
        productionValues({
          AUTH_ENABLE_CREDENTIALS: "true",
          AUTH_ALLOW_LOCAL_PRODUCTION_E2E: "false",
        }),
      ),
    ).toThrow("AUTH_ENABLE_CREDENTIALS");
  });

  it("rejects a development secret even for local production E2E", () => {
    expect(() =>
      validateEnv({
        NODE_ENV: "production",
        APP_URL: "http://127.0.0.1:3101",
        DATABASE_URL: "postgresql://app:secret@127.0.0.1:5432/accounting",
        AUTH_SECRET: "development-only-auth-secret-32chars",
        AUTH_URL: "http://127.0.0.1:3101/api/auth",
        AUTH_ENABLE_CREDENTIALS: "true",
        AUTH_ALLOW_LOCAL_PRODUCTION_E2E: "true",
      }),
    ).toThrow("AUTH_SECRET");
  });

  it("rejects the documented development auth secret in production", () => {
    expect(() =>
      validateEnv(productionValues({ AUTH_SECRET: "development-only-auth-secret-32chars" })),
    ).toThrow("AUTH_SECRET");
  });

  it("requires HTTPS for non-loopback production URLs", () => {
    expect(() =>
      validateEnv(productionValues({ APP_URL: "http://accounting.example.com" })),
    ).toThrow("APP_URL");
  });

  it("requires HTTPS for non-loopback production OIDC issuers", () => {
    expect(() => validateEnv(productionValues({ OIDC_ISSUER: "http://idp.example.com" }))).toThrow(
      "OIDC_ISSUER",
    );
  });

  it("allows loopback HTTP URLs for local production verification", () => {
    const env = validateEnv(
      productionValues({
        APP_URL: "http://localhost:3000",
        AUTH_URL: "http://127.0.0.1:3000/api/auth",
      }),
    );

    expect(insecureProductionUrls(env)).toEqual([]);
  });

  it.each(["true", "false"])(
    "accepts explicit credential toggle %s outside production",
    (value) => {
      expect(parseEnv({ AUTH_ENABLE_CREDENTIALS: value }).AUTH_ENABLE_CREDENTIALS).toBe(value);
    },
  );

  it("rejects invalid credential toggles", () => {
    expect(() => parseEnv({ AUTH_ENABLE_CREDENTIALS: "yes" })).toThrow();
    expect(() => parseEnv({ AUTH_ALLOW_LOCAL_PRODUCTION_E2E: "yes" })).toThrow();
  });
});
