// 全管轄の台帳（cities/<英字>/honbu.json）が、形の決まりを守り、
// 消防署の一覧（stations.ts）と届出の判定（src/rules/）と食い違わないことを確かめる。
// 広島は honbu-hiroshima.test.ts に個別の確認もある。
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { coverage, validateHonbu, type Filing, type Honbu } from "../../src/ledger/honbu.ts";
import { judgeFilings, type FilingFacts, type Jurisdiction, type Scene } from "../../src/rules/filings.ts";

const CITIES = new URL("../../cities/", import.meta.url);

// 管轄ごとの網羅の段階（stage1・stage2・stage3）。台帳を足したらここにも足す
const EXPECTED: Record<string, [boolean, boolean, boolean]> = {
  chiba: [true, true, false],
  fukuoka: [false, true, true],
  hamamatsu: [false, true, false],
  hiroshima: [false, true, false],
  kawasaki: [true, true, false],
  kitakyushu: [false, true, true],
  kobe: [false, true, false],
  kumamoto: [true, true, false],
  kyoto: [false, true, false],
  nagoya: [false, true, true],
  niigata: [false, true, false],
  okayama: [false, true, false],
  osaka: [true, true, false],
  sagamihara: [false, false, false],
  saitama: [true, true, true],
  sakai: [true, true, false],
  sapporo: [false, true, true],
  sendai: [false, true, true],
  shizuoka: [false, true, false],
  tokyo: [false, false, false],
  yokohama: [true, true, true],
};

// 判定の地域名が "<英字>-city" ではない管轄
const ID: Record<string, string> = { tokyo: "tokyo-tfd" };

const slugs = readdirSync(CITIES).filter((d) => existsSync(new URL(`${d}/honbu.json`, CITIES)));
const load = (slug: string): Honbu => JSON.parse(readFileSync(new URL(`${slug}/honbu.json`, CITIES), "utf8"));

test("台帳: 全管轄がそろっている", () => {
  assert.deepEqual(slugs.sort(), Object.keys(EXPECTED).sort());
});

// 手続ごとに、判定を呼ぶ場面と前提
const CASES: Record<string, [Scene, FilingFacts]> = {
  "shiyo-kaishi": ["use_start", {}],
  // 厨房設備で呼ぶ。has_duct は名古屋（排気ダクトの有無で決まる）のため
  "kaki-setsubi": ["fire_equipment", { facility: "kitchen", kitchen_kw: 400, has_duct: true }],
  kaen: ["bonfire", {}],
  // exhibition_hall は東京（観覧場・展示場の催しだけが対象）のため
  saimono: ["event", { exhibition_hall: true }],
  "ichiji-shiyo": ["temp_use", {}],
  dansui: ["water_outage", {}],
  roten: ["stall", { stall_fire: true }],
  "shoryo-kikenbutsu": ["small_hazmat", { residence: false }],
  koji: ["renovation", {}],
  "koji-keikaku": ["renovation", {}],
  // 川崎の改装工事等届は特定用途の建物だけが対象
  "kaiso-koji": ["renovation", { occupancy: "3ロ" }],
  yosetsu: ["hot_work", {}],
  kunren: ["drill", {}],
  "kunren-tokatsu": ["drill", {}],
};

/** 「第56条第3号」「第五十七条第一項」から、条までを取り出す */
const articles = (basis: string) => basis.match(/第[0-9一二三四五六七八九十百]+条(の[0-9一二三四五六七八九十]+)*/g) ?? [];

/** 様式。台帳に番号があれば番号、なければ名前が判定の様式に含まれること（判定が番号だけ・名前だけのことがある） */
function sameForm(f: Filing, form: string, where: string) {
  assert.ok(f.form, `${where}: 判定に様式（${form}）があるのに台帳にない`);
  const key = f.form.number ?? f.form.name ?? "";
  // 「危険物は別記様式第16号、指定可燃物は別記様式第17号」のように複数を1つに書いたものは、番号が1つでも一致すればよい
  const nums = key.match(/第[0-9]+(号の[0-9]+)*(号様式|の様式|号)?(の[0-9]+)*/g) ?? [];
  assert.ok(form.includes(key) || nums.some((n) => form.includes(n)), `${where}: 様式が違う（台帳 ${key} / 判定 ${form}）`);
}

for (const slug of slugs) {
  const h = load(slug);
  const id = ID[slug] ?? `${slug}-city`;

  test(`台帳 ${slug}: 形の決まりを守っている`, () => {
    assert.deepEqual(validateHonbu(h), []);
    assert.equal(h.id, id);
    const c = coverage(h);
    assert.deepEqual([c.stage1, c.stage2, c.stage3], EXPECTED[slug]);
  });

  // 京都・東京の消防署の一覧はこのリポジトリにないので比べない（京都は kyoto-shobo-soudan から写した。東京は空）
  if (slug !== "kyoto" && slug !== "tokyo") {
    test(`台帳 ${slug}: 消防署の一覧が stations.ts と同じ`, async () => {
      const { STATIONS } = await import(slug === "nagoya" ? "../../src/config/stations.ts" : `../../cities/${slug}/stations.ts`);
      assert.deepEqual(
        h.stations.list.map(({ name, area, address, tel }) => ({ name, ward: area, address, tel })),
        STATIONS.map(({ name, ward, address, tel }: { name: string; ward: string; address: string; tel: string }) => ({ name, ward, address, tel })),
      );
    });
  }

  test(`台帳 ${slug}: 期限・提出先・様式・根拠が届出の判定と同じ`, () => {
    for (const f of h.filings) {
      const where = `${slug} ${f.procedure}`;
      if (!f.rule_ref) continue;
      assert.ok(existsSync(new URL(`../../${f.rule_ref}`, import.meta.url)), `${where}: rule_ref のファイルがない`);
      const c = CASES[f.procedure];
      assert.ok(c, `${where}: 突き合わせる場面がない`);
      const r = judgeFilings(id as Jurisdiction, ...c).find((x) => x.procedure === f.procedure);
      assert.ok(r, `${where}: 判定がない`);

      // 訓練が「定めなし」の管轄は、判定が国の規則による通報だけを返す（条例の届出を返さない）ことを見る
      if (f.procedure === "kunren" && r.basis.startsWith("消防法施行規則")) {
        assert.notEqual(f.status, "定めあり", where);
        assert.equal(f.basis, r.basis, where);
        continue;
      }
      if (f.status === "定めなし") {
        // 工事計画・一時使用は、判定が「条例にその届出はない」と理由に書き、代わりに要る届出を条件つきで返す
        if (f.procedure === "koji") assert.match(r.reason, /工事計画そのものの届出(の定め)?は/, where);
        else if (f.procedure === "ichiji-shiyo") assert.match(r.reason, /規定はない/, where);
        else assert.equal(r.result, "not_required", where);
        assert.equal(f.basis, r.basis, where);
        continue;
      }
      if (f.status === "定めあり") assert.notEqual(r.result, "not_required", where);
      if (f.procedure === "koji" && f.status === "定めあり") {
        // 消防用設備等の工事計画書などの届出。判定は期限を deadline ではなく文の中に書くことがあるので、日数が文に出てくることを見る。
        // 横浜の期限（建築工事に着手する前）は判定に日数がなく、notes.md と prompt.ts の値なので、届出の名前が文にあることを見る
        const text = [r.reason, ...r.caveats].join(" ");
        const key = f.deadline?.match(/[0-9]+日前/)?.[0] ?? "設置等計画";
        assert.ok(text.includes(key) || r.deadline?.includes(key), `${where}: 期限（${key}）が判定にない: ${text}`);
      } else {
        assert.equal(f.deadline, r.deadline, where);
      }
      assert.equal(f.target, r.target, where);
      if (r.form) sameForm(f, r.form, where);
      // 設備の設置届の判定は設備ごとの号まで書くので、台帳の条をすべて含むことだけを見る
      if (f.procedure === "kaki-setsubi") for (const a of articles(f.basis)) assert.ok(r.basis.includes(a), `${where}: 根拠 ${a} が判定（${r.basis}）にない`);
      else assert.equal(f.basis, r.basis, where);
    }
  });

  // 判定が返す手続が、台帳から漏れていないこと
  test(`台帳 ${slug}: 判定が返す手続がすべて載っている`, () => {
    const listed = new Set(h.filings.map((f) => f.procedure));
    for (const [procedure, [scene, facts]] of Object.entries(CASES))
      for (const r of judgeFilings(id as Jurisdiction, scene, facts)) if (r.procedure === procedure) assert.ok(listed.has(procedure), `${slug}: ${procedure} が台帳にない`);
  });
}

test("台帳の検査: null で空けた値は、unverified に項目がないと問題になる", () => {
  const drop = (slug: string, word: string) => {
    const h = load(slug);
    return validateHonbu({ ...h, unverified: h.unverified.filter((u) => !u.item.includes(word)) });
  };
  assert.equal(drop("nagoya", "URL").length, 1);
  assert.equal(drop("kyoto", "住所").length, 1);
  assert.equal(drop("tokyo", "消防署の一覧").length, 1);
  assert.equal(drop("tokyo", "提出部数").length, 1);
});
