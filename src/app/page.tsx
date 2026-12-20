const foundations = [
  "入出金ベースの収支記録",
  "分類とCSV取込",
  "月別・分類別の決定的集計",
  "組織分離と監査イベント",
];

export default function Home() {
  return (
    <main className="min-h-screen bg-slate-50 px-6 py-10 text-slate-950">
      <section className="mx-auto flex max-w-5xl flex-col gap-8">
        <div className="rounded-3xl bg-white p-8 shadow-sm ring-1 ring-slate-200">
          <p className="text-sm font-medium text-slate-500">Simple Management Accounting</p>
          <h1 className="mt-3 text-3xl font-bold tracking-tight">簡易管理会計プラットフォーム</h1>
          <p className="mt-4 max-w-3xl text-base leading-7 text-slate-700">
            会計に詳しくない人でも、分類と過去データを登録するだけで、企業のお金の流れ、
            費用構造、予算と実績を直感的に理解できるツールです。現在は開発基盤の初期状態です。
          </p>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          {foundations.map((item) => (
            <div key={item} className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
              <h2 className="text-base font-semibold">{item}</h2>
              <p className="mt-2 text-sm leading-6 text-slate-600">
                Issue #1 の実装プランに沿って、段階的に追加される基盤機能です。
              </p>
            </div>
          ))}
        </div>
      </section>
    </main>
  );
}
