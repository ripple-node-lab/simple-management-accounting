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
  POSTGRES_DB: z.string().min(1).default("management_accounting"),
  POSTGRES_USER: z.string().min(1).default("app"),
  POSTGRES_PASSWORD: z.string().min(1).default("development-only"),
});

export type AppEnv = z.infer<typeof envSchema>;

export function parseEnv(input: Record<string, string | undefined>): AppEnv {
  return envSchema.parse({
    NODE_ENV: input.NODE_ENV,
    APP_URL: input.APP_URL,
    DATABASE_URL: input.DATABASE_URL,
    AUTH_SECRET: input.AUTH_SECRET,
    AUTH_URL: input.AUTH_URL,
    POSTGRES_DB: input.POSTGRES_DB,
    POSTGRES_USER: input.POSTGRES_USER,
    POSTGRES_PASSWORD: input.POSTGRES_PASSWORD,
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
  ].filter((value): value is string => value !== null);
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

  return env;
}
