"use server";

import { AuthError } from "next-auth";
import { redirect } from "next/navigation";
import { signIn, signOut } from "@/auth";

function signInErrorPath(error: AuthError): string {
  return error.type === "CredentialsSignin" ? "/signin?error=credentials" : "/signin?error=auth";
}

export async function signInWithCredentials(formData: FormData): Promise<void> {
  try {
    await signIn("credentials", {
      email: formData.get("email"),
      password: formData.get("password"),
      redirectTo: "/",
    });
  } catch (error) {
    if (error instanceof AuthError) {
      redirect(signInErrorPath(error));
    }

    throw error;
  }
}

export async function signInWithOidc(): Promise<void> {
  try {
    await signIn("oidc", { redirectTo: "/" });
  } catch (error) {
    if (error instanceof AuthError) {
      redirect(signInErrorPath(error));
    }

    throw error;
  }
}

export async function signOutToHome(): Promise<void> {
  await signOut({ redirectTo: "/" });
}
