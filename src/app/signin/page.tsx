import { auth, credentialsEnabled as credentialsProviderEnabled, oidcConfigured } from "@/auth";
import { redirect } from "next/navigation";
import { signInWithCredentials, signInWithOidc } from "@/server/auth/actions";

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const session = await auth();
  const params = await searchParams;
  const error = Array.isArray(params.error) ? params.error[0] : params.error;

  if (session?.user) {
    redirect("/");
  }

  const credentialsEnabled = credentialsProviderEnabled();
  const oidcEnabled = oidcConfigured();

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-6 py-10 text-slate-950">
      <section className="w-full max-w-md rounded-3xl bg-white p-8 shadow-sm ring-1 ring-slate-200">
        <p className="text-sm font-medium text-slate-500">Simple Management Accounting</p>
        <h1 className="mt-3 text-2xl font-bold tracking-tight">ログイン</h1>
        <p className="mt-3 text-sm leading-6 text-slate-600">
          組織の管理会計データにアクセスするにはログインが必要です。
        </p>

        {error ? (
          <p className="mt-6 rounded-lg bg-red-50 p-3 text-sm text-red-900">
            {error === "credentials"
              ? "メールアドレスまたはパスワードが正しくありません。"
              : "ログインに失敗しました。時間をおいて再度お試しください。"}
          </p>
        ) : null}

        {credentialsEnabled ? (
          <form action={signInWithCredentials} className="mt-6 flex flex-col gap-4">
            <label className="flex flex-col gap-2 text-sm font-medium">
              メールアドレス
              <input
                name="email"
                type="email"
                required
                autoComplete="email"
                className="rounded-lg border border-slate-300 px-3 py-2"
              />
            </label>
            <label className="flex flex-col gap-2 text-sm font-medium">
              パスワード
              <input
                name="password"
                type="password"
                required
                autoComplete="current-password"
                className="rounded-lg border border-slate-300 px-3 py-2"
              />
            </label>
            <button
              type="submit"
              className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700"
            >
              開発用アカウントでログイン
            </button>
          </form>
        ) : null}

        {oidcEnabled ? (
          <form action={signInWithOidc} className="mt-4">
            <button
              type="submit"
              className="w-full rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold hover:bg-slate-50"
            >
              SSOでログイン
            </button>
          </form>
        ) : null}

        {!credentialsEnabled && !oidcEnabled ? (
          <p className="mt-6 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
            有効な認証方式がありません。OIDC環境変数を設定してください。
          </p>
        ) : null}
      </section>
    </main>
  );
}
