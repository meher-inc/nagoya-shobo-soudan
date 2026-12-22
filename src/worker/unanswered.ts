// 「答えられなかった」回答の判定（知識の穴を数えるため）。AI は呼ばず、できあがった回答文とルール判定の結果だけで決める。
// 回答文に「未確認」などの言い回しがあることを必須にする。ルール判定が無い・条件次第というだけでは数えない
// （判定に無い論点は Web 検索で答えられることが多く、条件次第は足りない情報を聞く通常の流れなので、数えすぎになる）。
import { missingForQuestion, type RulesResult } from "../rules/extract.ts";

/**
 * - need_info: 相談者の情報（面積など）も足りていない。知識の穴とは限らない
 * - no_rule: 聞かれたことに当たるルール判定が無い（src/rules の穴の候補）
 * - beyond_rule: ルール判定はあるが、その外のこと（様式・提出方法など）を確かめられなかった
 */
export type UnansweredKind = "need_info" | "no_rule" | "beyond_rule";

// 「未確認の場合は」「確認できないときは」のような仮定・手順の説明は数えない
const NOT_CONDITION = "(?!の?(?:場合|とき|時|まま)|なら|であれば)";
const MARKER = new RegExp(
  `(?:未確認|確認(?:が|は|を)?(?:でき(?:ません|ていません|ていない|なかった)|取れ(?:ません|ていません|ていない|なかった))|確かめ(?:られ|ることができ)(?:ません|ていません|ていない|なかった)|見つ(?:かりません|からなかった|けられません|けられなかった))${NOT_CONDITION}`,
);
// 「ご相談内容からは階数が確認できません」は相談者の情報の不足で、知識の穴ではない
const FROM_USER = /(?:相談文|相談内容|相談の内容|いただいた(?:情報|内容))(?:から|だけ|では|に)/;
// 全国版の判定の根拠に必ず付く断り（src/rules/filings.ts の「所在地の市町村の条例は未確認」）。毎回出るので数えない
const GENERAL_NOTE = /(?:所在地|市町村)[^。\n]{0,10}条例[^。\n]{0,4}(?:は|が|を)(?:未確認|確認でき(?:ていません|ていない|ません))/g;

/** 回答文に、確かめられなかったことを示す言い回しがあるか */
export function saysUnconfirmed(answer: string): boolean {
  return answer
    .normalize("NFKC")
    .replace(/[*_`「」]/g, "")
    .replace(GENERAL_NOTE, "")
    .split(/[。\n]/)
    .some((s) => MARKER.test(s) && !FROM_USER.test(s));
}

/** 答えられなかった回答の種別。答えられていれば null */
export function unansweredKind(answer: string, rules: RulesResult | null, userTexts: string[]): UnansweredKind | null {
  if (!saysUnconfirmed(answer)) return null;
  if (missingForQuestion(rules, userTexts).length) return "need_info";
  if (!rules || (!rules.filings.length && !rules.asked.length)) return "no_rule";
  return "beyond_rule";
}

/** events の prop（「種別:地域」）。地域は service.ts の id から取るので、都市版の生成（gen-city.py）でそのまま切り替わる */
export function unansweredProp(kind: UnansweredKind, serviceId: string): string {
  return `${kind}:${serviceId.replace(/-?shobo-soudan$/, "") || "unknown"}`;
}
