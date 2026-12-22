// 「答えられなかった」回答の判定（src/worker/unanswered.ts）
import { test } from "node:test";
import assert from "node:assert/strict";
import { runRules } from "../../src/rules/extract.ts";
import { ASSISTANT_FALLBACK } from "../../src/config/prompt.ts";
import { SERVICE } from "../../src/config/service.ts";
import { EVENT_NAMES, isClientEvent, isValidProp } from "../../src/worker/events.ts";
import { saysUnconfirmed, unansweredKind, unansweredProp } from "../../src/worker/unanswered.ts";

test("確かめられなかったことを示す言い回しを拾う", () => {
  for (const s of [
    "届出の期限は未確認です。",
    "様式名は**未確認**のため、所轄の消防署で確かめてください。",
    "様式番号は「未確認」です",
    "手数料は公式ページで確認できませんでした。",
    "条番号までは確認できていません。",
    "期限の日数は確認が取れませんでした。",
    "基準の数値は確かめられませんでした。",
    "期限を確かめることができませんでした。",
    "該当する規定は見つかりませんでした。",
    "確認できなかったため、数値は書いていません。",
  ])
    assert.ok(saysUnconfirmed(s), s);
});

test("ふつうの案内・仮定・相談者の情報の不足は拾わない", () => {
  for (const s of [
    "出す前に所轄の消防署で確認してください。",
    "延べ面積が未確認の場合は、登記簿で確かめられます。",
    "図面で確認できないときは、管理会社に聞いてください。",
    "確認できなかった場合は、消防署に聞いてください。",
    "ご相談内容からは、建物の階数が確認できません。延べ面積は何㎡ですか？",
    "条件次第です。収容人員は何人ですか？",
    "公式ページで確認できました。",
    ASSISTANT_FALLBACK,
    "",
  ])
    assert.ok(!saysUnconfirmed(s), s);
});

test("全国版の判定に必ず付く断りだけなら数えず、ほかにもあれば数える", () => {
  assert.ok(!saysUnconfirmed("消火器は必要になる目安です。所在地の市町村の条例は未確認です。"));
  assert.ok(saysUnconfirmed("所在地の市町村の条例は未確認です。様式も未確認です。"));
});

test("種別は、足りない情報・ルール判定の有無で分ける", () => {
  const kind = (q: string, answer = "この点は未確認です。") => unansweredKind(answer, runRules("nagoya-city", [q]), [q]);
  assert.equal(kind("屋上に看板を付けます。色の決まりはありますか？"), "no_rule");
  assert.equal(kind("飲食店です。"), "need_info");
  assert.equal(kind("延べ350㎡の事務所です。消火器は必要ですか？"), "beyond_rule");
  assert.equal(kind("屋上に看板を付けます。色の決まりはありますか？", "色の決まりは消防法令にはありません。"), null);
  assert.equal(kind("飲食店です。", "延べ面積は何㎡ですか？"), null);
});

test("prop は「種別:地域」で events の形式を通り、画面からは送れない", () => {
  assert.equal(unansweredProp("no_rule", "nagoya-shobo-soudan"), "no_rule:nagoya");
  assert.equal(unansweredProp("no_rule", "shobo-soudan"), "no_rule:unknown");
  for (const k of ["need_info", "no_rule", "beyond_rule"] as const) assert.ok(isValidProp(unansweredProp(k, SERVICE.id)));
  assert.ok((EVENT_NAMES as readonly string[]).includes("answer_unconfirmed"));
  assert.ok(!isClientEvent("answer_unconfirmed"));
});
