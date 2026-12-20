import { PrismaAdapter } from "@auth/prisma-adapter";
import bcrypt from "bcryptjs";
import NextAuth, { AuthError } from "next-auth";
import type { OIDCConfig } from "next-auth/providers";
import Credentials from "next-auth/providers/credentials";
import { z } from "zod";
import { prisma } from "@/server/db/prisma";
import {
  localProductionE2ECredentialsEnabled,
  localProductionE2EUsesLoopback,
  parseEnv,
} from "@/lib/env";

const credentialsSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

type OidcProfile = {
  sub?: string;
  email?: string;
  name?: string;
  picture?: string;
};

function hasOidcEnvironment(): boolean {
  return Boolean(
    process.env.OIDC_ISSUER && process.env.OIDC_CLIENT_ID && process.env.OIDC_CLIENT_SECRET,
  );
}

export function oidcConfigured(): boolean {
  return hasOidcEnvironment();
}

function configuredOidcProvider(): OIDCConfig<OidcProfile> | null {
  const issuer = process.env.OIDC_ISSUER;
  const clientId = process.env.OIDC_CLIENT_ID;
  const clientSecret = process.env.OIDC_CLIENT_SECRET;

  if (!issuer || !clientId || !clientSecret) {
    return null;
  }

  return {
    id: "oidc",
    name: "SSO",
    type: "oidc",
    issuer,
    clientId,
    clientSecret,
    profile(profile) {
      if (!profile.sub) {
        throw new Error("OIDC profile does not include sub");
      }
      if (!profile.email) {
        throw new Error("OIDC profile does not include email");
      }

      return {
        id: profile.sub,
        email: profile.email.trim().toLowerCase(),
        name: profile.name,
        image: profile.picture,
      };
    },
  };
}

export function credentialsEnabled(): boolean {
  if (process.env.NODE_ENV === "production") {
    try {
      const env = parseEnv(process.env);
      return localProductionE2ECredentialsEnabled(env) && localProductionE2EUsesLoopback(env);
    } catch {
      return false;
    }
  }

  if (process.env.AUTH_ENABLE_CREDENTIALS !== undefined) {
    return process.env.AUTH_ENABLE_CREDENTIALS === "true";
  }

  return true;
}

const oidcProvider = configuredOidcProvider();

export const { handlers, auth, signIn, signOut } = NextAuth({
  adapter: PrismaAdapter(prisma),
  trustHost: true,
  session: { strategy: "jwt" },
  providers: [
    ...(oidcProvider ? [oidcProvider] : []),
    ...(credentialsEnabled()
      ? [
          Credentials({
            name: "開発用ログイン",
            credentials: {
              email: { label: "メールアドレス", type: "email" },
              password: { label: "パスワード", type: "password" },
            },
            async authorize(credentials) {
              const parsed = credentialsSchema.safeParse(credentials);
              if (!parsed.success) {
                return null;
              }

              const email = parsed.data.email.trim().toLowerCase();
              const user = await prisma.user.findUnique({
                where: { email },
              });

              if (!user?.passwordHash) {
                return null;
              }

              const valid = await bcrypt.compare(parsed.data.password, user.passwordHash);
              if (!valid) {
                return null;
              }

              return {
                id: user.id,
                email: user.email,
                name: user.name,
              };
            },
          }),
        ]
      : []),
  ],
  pages: {
    signIn: "/signin",
  },
  logger: {
    error(error) {
      if (error instanceof AuthError && error.type === "CredentialsSignin") {
        console.warn("[auth][info] Invalid credentials sign-in attempt");
        return;
      }

      console.error(error);
    },
  },
  callbacks: {
    async jwt({ token, user }) {
      if (user?.id) {
        token.userId = user.id;
      }

      return token;
    },
    async session({ session, token }) {
      if (typeof token.userId === "string") {
        session.user.id = token.userId;
      }

      return session;
    },
  },
});
