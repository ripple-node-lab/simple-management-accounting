import { z } from "zod";

const httpUrlSchema = z
  .string()
  .url()
  .refine((value) => ["http:", "https:"].includes(new URL(value).protocol), {
    message: "Must be an HTTP or HTTPS URL",
  });

const postgresUrlSchema = z
  .string()
  .url()
  .refine((value) => ["postgres:", "postgresql:"].includes(new URL(value).protocol), {
    message: "Must be a PostgreSQL URL",
  });

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  APP_URL: httpUrlSchema.default("http://localhost:3000"),
  DATABASE_URL: postgresUrlSchema.optional(),
  AUTH_SECRET: z
    .string()
    .min(32)
    .refine((value) => value.trim().length >= 32, {
      message: "Must contain at least 32 non-whitespace characters",
    })
    .optional(),
  AUTH_URL: httpUrlSchema.optional(),
  AUTH_ENABLE_CREDENTIALS: z.enum(["true", "false"]).optional(),
  OIDC_ISSUER: httpUrlSchema.optional(),
  OIDC_CLIENT_ID: z.string().min(1).optional(),
  OIDC_CLIENT_SECRET: z.string().min(1).optional(),
  POSTGRES_DB: z.string().min(1).default("management_accounting"),
  POSTGRES_USER: z.string().min(1).default("app"),
  POSTGRES_PASSWORD: z.string().min(1).default("development-only"),
});

export type AppEnv = z.infer<typeof envSchema>;

function withoutEmptyStrings(
  input: Record<string, string | undefined>,
): Record<string, string | undefined> {
  return Object.fromEntries(
    Object.entries(input).map(([key, value]) => [key, value === "" ? undefined : value]),
  );
}

export function parseEnv(input: Record<string, string | undefined>): AppEnv {
  const values = withoutEmptyStrings(input);

  return envSchema.parse({
    NODE_ENV: values.NODE_ENV,
    APP_URL: values.APP_URL,
    DATABASE_URL: values.DATABASE_URL,
    AUTH_SECRET: values.AUTH_SECRET,
    AUTH_URL: values.AUTH_URL,
    AUTH_ENABLE_CREDENTIALS: values.AUTH_ENABLE_CREDENTIALS,
    OIDC_ISSUER: values.OIDC_ISSUER,
    OIDC_CLIENT_ID: values.OIDC_CLIENT_ID,
    OIDC_CLIENT_SECRET: values.OIDC_CLIENT_SECRET,
    POSTGRES_DB: values.POSTGRES_DB,
    POSTGRES_USER: values.POSTGRES_USER,
    POSTGRES_PASSWORD: values.POSTGRES_PASSWORD,
  });
}

export function missingProductionSecrets(env: AppEnv): string[] {
  if (env.NODE_ENV !== "production") {
    return [];
  }

  return [
    env.DATABASE_URL ? null : "DATABASE_URL",
    env.AUTH_SECRET ? null : "AUTH_SECRET",
    env.AUTH_URL ? null : "AUTH_URL",
    env.OIDC_ISSUER ? null : "OIDC_ISSUER",
    env.OIDC_CLIENT_ID ? null : "OIDC_CLIENT_ID",
    env.OIDC_CLIENT_SECRET ? null : "OIDC_CLIENT_SECRET",
  ].filter((value): value is string => value !== null);
}

function isSecureProductionUrl(value: string): boolean {
  const url = new URL(value);
  const isLoopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);

  return url.protocol === "https:" || isLoopback;
}

export function insecureProductionUrls(env: AppEnv): string[] {
  if (env.NODE_ENV !== "production") {
    return [];
  }

  return [
    env.APP_URL && !isSecureProductionUrl(env.APP_URL) ? "APP_URL" : null,
    env.AUTH_URL && !isSecureProductionUrl(env.AUTH_URL) ? "AUTH_URL" : null,
    env.OIDC_ISSUER && !isSecureProductionUrl(env.OIDC_ISSUER) ? "OIDC_ISSUER" : null,
  ].filter((value): value is string => value !== null);
}

export function insecureProductionSecrets(env: AppEnv): string[] {
  if (env.NODE_ENV !== "production") {
    return [];
  }

  return [env.AUTH_SECRET?.startsWith("development-only") ? "AUTH_SECRET" : null].filter(
    (value): value is string => value !== null,
  );
}

export function validateEnv(input: Record<string, string | undefined> = process.env): AppEnv {
  const env = parseEnv(input);
  const missing = missingProductionSecrets(env);

  if (missing.length > 0) {
    throw new Error(`Missing required production environment variables: ${missing.join(", ")}`);
  }

  const insecureUrls = insecureProductionUrls(env);

  if (insecureUrls.length > 0) {
    throw new Error(`Production URLs must use HTTPS: ${insecureUrls.join(", ")}`);
  }

  if (env.NODE_ENV === "production" && env.AUTH_ENABLE_CREDENTIALS === "true") {
    throw new Error("AUTH_ENABLE_CREDENTIALS must not be true in production");
  }

  const insecureSecrets = insecureProductionSecrets(env);

  if (insecureSecrets.length > 0) {
    throw new Error(
      `Production secrets must not use development values: ${insecureSecrets.join(", ")}`,
    );
  }

  return env;
}
