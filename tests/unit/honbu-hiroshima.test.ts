// 広島市消防局の台帳（cities/hiroshima/honbu.json）が、形の決まりを守り、
// 消防署の一覧（cities/hiroshima/stations.ts）と届出の判定（src/rules/cities/hiroshima.ts）と食い違わないことを確かめる。
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { coverage, validateHonbu, type Honbu } from "../../src/ledger/honbu.ts";
import { judgeFilings, type FilingFacts, type Scene } from "../../src/rules/filings.ts";
import { STATIONS } from "../../cities/hiroshima/stations.ts";

const honbu: Honbu = JSON.parse(readFileSync(new URL("../../cities/hiroshima/honbu.json", import.meta.url), "utf8"));
const J = "hiroshima-city" as const;

test("広島の台帳: 形の決まりを守っている", () => {
  assert.deepEqual(validateHonbu(honbu), []);
  assert.equal(honbu.id, J);
});

test("広島の台帳: 消防署の一覧が stations.ts と同じ", () => {
  assert.deepEqual(
    honbu.stations.list.map(({ name, area, address, tel }) => ({ name, ward: area, address, tel })),
    STATIONS.map((s) => ({ ...s })),
  );
});

// 手続ごとに、判定を呼ぶ場面と前提
const CASES: Record<string, [Scene, FilingFacts]> = {
  "shiyo-kaishi": ["use_start", {}],
  "kaki-setsubi": ["fire_equipment", { facility: "kitchen", kitchen_kw: 400 }],
  kaen: ["bonfire", {}],
  saimono: ["event", {}],
  dansui: ["water_outage", {}],
  roten: ["stall", { stall_fire: true }],
  "shoryo-kikenbutsu": ["small_hazmat", { residence: false }],
  koji: ["renovation", {}],
  yosetsu: ["hot_work", {}],
};

test("広島の台帳: 期限・提出先・様式・根拠が届出の判定と同じ", () => {
  for (const [procedure, [scene, facts]] of Object.entries(CASES)) {
    const f = honbu.filings.find((x) => x.procedure === procedure);
    assert.ok(f, `${procedure} が台帳にない`);
    const r = judgeFilings(J, scene, facts).find((x) => x.procedure === procedure);
    assert.ok(r, `${procedure} の判定がない`);
    if (f.status === "定めなし") {
      assert.equal(r.result, "not_required", procedure);
      assert.equal(r.basis, f.basis, procedure);
      continue;
    }
    if (r.deadline) assert.equal(f.deadline, r.deadline, procedure);
    assert.equal(f.target, r.target, procedure);
    if (r.form && f.form) assert.equal(r.form, `${f.form.name}（${f.form.number ?? "様式番号なし"}）`, procedure);
    // 厨房設備の判定は号まで書くので、台帳の条（第56条）を含むことだけを見る
    if (procedure === "kaki-setsubi") assert.match(r.basis, /広島市火災予防条例 第56条/);
    else assert.equal(r.basis, f.basis, procedure);
  }
});

test("広島の台帳: 判定のプログラムを指す届出は、すべて突き合わせている", () => {
  const withRule = honbu.filings.filter((f) => f.rule_ref === "src/rules/cities/hiroshima.ts").map((f) => f.procedure);
  assert.deepEqual(withRule.sort(), Object.keys(CASES).sort());
});

test("広島の台帳: 網羅の段階は2（電子申請の方法が未確認なので1は満たさない）", () => {
  assert.deepEqual(coverage(honbu), { stage1: false, stage2: true, stage3: false });
});
