// 消防本部の台帳（1本部1ファイル、cities/<英字>/honbu.json）の型と検査。
// 台帳に入れるのは条件分岐のいらない事実（提出先・部数・期限・様式・根拠・電子申請の入口）だけ。
// 届出の要否の判定は src/rules/ に残し、台帳の値と食い違わないことを tests/unit/honbu-*.test.ts で確かめる。
// 「定めなし」は条例・規則を確かめた範囲（checked_scope）と一緒に書く。確かめていないものは「未確認」。

export type Sourced = {
  /** url は、資料の名前だけが分かっていて URL を控えていないとき null（unverified に URL の項目を書く） */
  sources: { label: string; url: string | null }[];
  /** 確かめた日（YYYY-MM-DD） */
  checked: string;
};

/** 確かめた日や出所そのものが分からないことがある欄（消防署の一覧・提出のしかた）。分からなければ checked は null（unverified に書く） */
export type MaybeSourced = Omit<Sourced, "checked"> & { checked: string | null };

export type Municipality = {
  /** 総務省の全国地方公共団体コード。確かめていなければ null */
  code: string | null;
  name: string;
  relation: "本体" | "事務の受託" | "構成団体";
  /** その区域に適用される火災予防条例。確かめていなければ「未確認」 */
  ordinance: string;
};

/** address は、名前と電話番号だけを控えていて住所を確かめていないとき null（unverified に住所の項目を書く） */
export type Station = { name: string; area: string; address: string | null; tel: string; yobo_tel?: string };

export type EApplicationMethod = "e-Gov" | "独自システム" | "メール" | "なし" | "未確認";

export type Filing = Sourced & {
  /** 手続の名前。src/rules/ の FilingVerdict.procedure と同じものを使う */
  procedure: string;
  status: "定めあり" | "定めなし" | "未確認";
  title: string;
  deadline?: string;
  /** 対象の要約。細かい条件は判定のプログラムにある */
  scope?: string;
  target?: string;
  /** 名前か番号のどちらかは必ず書く。確かめていない方は null */
  form?: { name: string | null; number: string | null; url?: string };
  inspection?: string;
  basis: string;
  /** 判定のプログラムの場所 */
  rule_ref?: string;
  /** 確かめた範囲。「定めなし」と書くときは必須 */
  checked_scope?: "全文" | "該当の条" | "公式ページ";
  note?: string;
};

export type Honbu = {
  /** 判定の地域名（src/rules/ の Jurisdiction）と同じ */
  id: string;
  name: string;
  kind: "単独" | "組合" | "広域連合" | "都道府県";
  prefecture: string;
  municipalities: Municipality[];
  contacts: { role: string; tel: string }[];
  stations: MaybeSourced & { list: Station[] };
  ordinance: Sourced & { name: string; effective: string; rule_name: string };
  submission: MaybeSourced & {
    copies: string;
    forms_page: string | null;
    e_application: { method: EApplicationMethod; url?: string; procedures: string[] };
  };
  filings: Filing[];
  unverified: { item: string; reason: string; next: string }[];
};

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const KINDS = ["単独", "組合", "広域連合", "都道府県"];
const STATUSES = ["定めあり", "定めなし", "未確認"];
const METHODS = ["e-Gov", "独自システム", "メール", "なし", "未確認"];

function sourced(where: string, s: Sourced, errors: string[]) {
  if (!DATE.test(s.checked ?? "")) errors.push(`${where}: checked が YYYY-MM-DD ではない`);
  if (!s.sources?.length) errors.push(`${where}: sources がない`);
  sourceUrls(where, s.sources, errors);
}

function sourceUrls(where: string, sources: Sourced["sources"], errors: string[]) {
  for (const x of sources ?? []) if (!x.label || (x.url !== null && !/^https:\/\//.test(x.url ?? ""))) errors.push(`${where}: sources の label か url が正しくない`);
}

/** checked が null の欄。empty（値を何も書いていない）なら sources もなくてよい */
function maybeSourced(where: string, s: MaybeSourced, empty: boolean, errors: string[]) {
  if (s?.checked !== null) return sourced(where, s as Sourced, errors);
  if (!empty && !s.sources?.length) errors.push(`${where}: sources がない`);
  sourceUrls(where, s.sources, errors);
}

/** 台帳の形と決まりを検査し、問題を文で返す（問題がなければ空の配列） */
export function validateHonbu(h: Honbu): string[] {
  const e: string[] = [];
  if (!/^[a-z][a-z-]*$/.test(h.id ?? "")) e.push("id は英小文字とハイフン");
  if (!h.name || !h.prefecture) e.push("name と prefecture は必須");
  if (!KINDS.includes(h.kind)) e.push("kind が正しくない");
  if (!h.municipalities?.some((m) => m.relation === "本体" || m.relation === "構成団体")) e.push("municipalities に本体か構成団体がない");
  maybeSourced("stations", h.stations, !h.stations?.list?.length, e);
  for (const s of h.stations?.list ?? []) if (!s.name || !s.area || s.address === "" || s.address === undefined || !s.tel) e.push(`stations: ${s.name || "名前なし"} に空の項目がある`);
  sourced("ordinance", h.ordinance, e);
  const sub = h.submission;
  maybeSourced("submission", sub, sub?.copies === "未確認" && sub.forms_page === null && sub.e_application?.method === "未確認", e);
  if (!METHODS.includes(h.submission?.e_application?.method)) e.push("submission.e_application.method が正しくない");
  const seen = new Set<string>();
  for (const f of h.filings ?? []) {
    const w = `filings.${f.procedure}`;
    if (seen.has(f.procedure)) e.push(`${w}: 重複している`);
    seen.add(f.procedure);
    if (!STATUSES.includes(f.status)) e.push(`${w}: status が正しくない`);
    if (!f.title || !f.basis) e.push(`${w}: title と basis は必須`);
    if (f.status === "定めあり" && (!f.deadline || !f.target)) e.push(`${w}: 定めありなら deadline と target は必須`);
    if (f.form && !f.form.name && !f.form.number) e.push(`${w}: form は名前か番号のどちらかが必須`);
    if (f.status === "定めなし" && !f.checked_scope) e.push(`${w}: 定めなしなら checked_scope は必須`);
    sourced(w, f, e);
  }
  for (const u of h.unverified ?? []) if (!u.item || !u.reason || !u.next) e.push("unverified に空の項目がある");
  // null で空けた値は、確かめていない項目として必ず残す
  const open = (h.unverified ?? []).map((u) => u.item).join("\n");
  const noUrl = [h.stations, h.ordinance, h.submission, ...(h.filings ?? [])].some((s) => s?.sources?.some((x) => x.url === null));
  if (noUrl && !open.includes("URL")) e.push("url が null の出所があるのに、unverified に URL の項目がない");
  if (h.stations?.list?.some((s) => s.address === null) && !open.includes("住所")) e.push("住所が null の消防署があるのに、unverified に住所の項目がない");
  if ((h.stations?.checked === null || !h.stations?.list?.length) && !open.includes("消防署の一覧")) e.push("消防署の一覧か確かめた日がないのに、unverified に消防署の一覧の項目がない");
  if (h.submission?.checked === null && !open.includes("提出部数")) e.push("提出のしかたを確かめていないのに、unverified に提出部数の項目がない");
  return e;
}

/** 網羅の段階。1: 提出先と出し方がそろう / 2: 条例の届出に「未確認」がない / 3: 定めありの届出すべてに判定のプログラムがある */
export function coverage(h: Honbu): { stage1: boolean; stage2: boolean; stage3: boolean } {
  const stage1 = h.stations.list.length > 0 && h.submission.forms_page !== null && h.submission.e_application.method !== "未確認";
  const stage2 = h.filings.length > 0 && h.filings.every((f) => f.status !== "未確認");
  const stage3 = stage2 && h.filings.filter((f) => f.status === "定めあり").every((f) => !!f.rule_ref);
  return { stage1, stage2, stage3 };
}
