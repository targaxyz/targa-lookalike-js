// The Python package's tests, ported one for one.
import assert from "node:assert/strict";
import { test } from "node:test";

import * as tl from "targa-lookalike";

const CYR_A = "а"; // CYRILLIC SMALL LETTER A
const CYR_O = "о"; // CYRILLIC SMALL LETTER O
const GRK_O = "ο"; // GREEK SMALL LETTER OMICRON
const set = (...items) => new Set(items);

test("unicode version is known", () => {
  assert.match(tl.UNICODE_VERSION, /^\d+\.\d+\.\d+$/);
});

// skeleton / isConfusable

test("cyrillic letter in latin name", () => {
  assert.ok(tl.isConfusable(`P${CYR_A}vel`, "Pavel"));
  assert.equal(tl.skeleton(`P${CYR_A}vel`), tl.skeleton("Pavel"));
});

test("known lookalikes", () => {
  for (const [fake, real] of [
    ["telegrarn", "telegram"], // rn ~ m
    ["paypa1", "paypal"], // 1 ~ l
    ["G00GLE", "GOOGLE"], // 0 ~ O
    [`g${GRK_O}${CYR_O}gle`, "google"],
    ["Ｐａｖｅｌ", "Pavel"], // fullwidth letters
  ]) {
    assert.ok(tl.isConfusable(fake, real), fake);
  }
});

test("zero-width characters are ignored", () => {
  assert.ok(tl.isConfusable("pa​vel", "pavel"));
  assert.ok(tl.isConfusable("pa­vel", "pavel")); // soft hyphen
});

test("digit zero only matches capital O", () => {
  // confusables.txt maps 0 to O, not to o; documented in the README.
  assert.ok(!tl.isConfusable("g00gle", "google"));
});

test("different names are not confusable", () => {
  assert.ok(!tl.isConfusable("Pavel", "Pablo"));
  assert.ok(!tl.isConfusable("telegram", "instagram"));
});

test("identical strings are confusable per UTS #39", () => {
  assert.ok(tl.isConfusable("Pavel", "Pavel"));
});

test("case is kept unless asked", () => {
  assert.ok(!tl.isConfusable("PAVEL", "pavel"));
  assert.ok(tl.isConfusable("PAVEL", "pavel", { ignoreCase: true }));
  assert.ok(tl.isConfusable("STRASSE", "Straße", { ignoreCase: true })); // full case folding
});

test("skeleton of plain ascii word is stable", () => {
  assert.equal(tl.skeleton("hello"), tl.skeleton(tl.skeleton("hello")));
  assert.equal(tl.skeleton(""), "");
});

// scripts / mixedScript

test("scripts", () => {
  assert.deepEqual(tl.scripts("Pavel"), set("Latin"));
  assert.deepEqual(tl.scripts(`P${CYR_A}vel`), set("Latin", "Cyrillic"));
  assert.deepEqual(tl.scripts("Привет"), set("Cyrillic"));
  assert.deepEqual(tl.scripts("123 !?"), set());
});

test("mixed", () => {
  for (const s of [`P${CYR_A}vel`, `g${GRK_O}ogle`, "Telegram Телеграм"]) assert.ok(tl.mixedScript(s), s);
});

test("not mixed", () => {
  for (const s of [
    "Pavel",
    "Привет",
    "Pavel 2024!",
    "東京タワー", // Han + Katakana: Japanese
    "ひらがなとカタカナと漢字", // Hiragana + Katakana + Han
    "한국어 漢字", // Hangul + Han: Korean
    "Ελληνικά",
    "",
    "123",
  ]) {
    assert.ok(!tl.mixedScript(s), s);
  }
});

// wholeScriptConfusables

test("all-cyrillic word that passes for latin", () => {
  const word = "аре"; // Cyrillic "аре"
  assert.ok(!tl.mixedScript(word));
  assert.ok(tl.wholeScriptConfusables(word).has("Latin"));
});

test("latin word that cyrillic can fake", () => {
  assert.ok(tl.wholeScriptConfusables("scope").has("Cyrillic"));
});

test("no whole-script confusable", () => {
  assert.deepEqual(tl.wholeScriptConfusables("Привет"), set());
  assert.deepEqual(tl.wholeScriptConfusables("123"), set());
  assert.deepEqual(tl.wholeScriptConfusables(""), set());
});

test("whole-script excludes own script", () => {
  assert.ok(!tl.wholeScriptConfusables("scope").has("Latin"));
});

// isLookalikeDomain

test("lookalike domains", () => {
  assert.ok(tl.isLookalikeDomain("telegrarn.org", "telegram.org"));
  assert.ok(tl.isLookalikeDomain(`p${CYR_A}ypal.com`, "paypal.com"));
});

test("punycode domain is decoded", () => {
  assert.ok(tl.isLookalikeDomain("xn--pypal-4ve.com", "paypal.com"));
});

test("same domain is not a lookalike", () => {
  assert.ok(!tl.isLookalikeDomain("telegram.org", "TELEGRAM.org."));
  assert.ok(!tl.isLookalikeDomain("telegram.org", "telegram.com"));
  assert.ok(!tl.isLookalikeDomain("example.com", "example.net"));
});

test("bad punycode does not throw", () => {
  assert.ok(!tl.isLookalikeDomain("xn--!!!.com", "example.com"));
});

// skeletonDistance

test("skeleton distance", () => {
  assert.equal(tl.skeletonDistance(`P${CYR_A}vel`, "Pavel"), 0);
  assert.equal(tl.skeletonDistance("telgram", "telegram"), 1); // deletion
  assert.equal(tl.skeletonDistance("teelgram", "telegram"), 1); // adjacent swap
  assert.equal(tl.skeletonDistance("", "abc"), 3);
  assert.equal(tl.skeletonDistance("abc", ""), 3);
});

// impersonates

const ADMINS = ["binance", "Pavel Durov", "@targa_admin"];

test("impersonates: same name is not a match by default", () => {
  assert.equal(tl.impersonates("Binance", ADMINS), null);
  assert.equal(tl.impersonates("@binance", ADMINS), null);
});

test("impersonates: identical on request", () => {
  assert.deepEqual(tl.impersonates("pavel durov", ADMINS, { identical: true }), {
    protected: "Pavel Durov",
    kind: "identical",
  });
});

test("impersonates: confusable", () => {
  assert.equal(tl.impersonates(`P${CYR_A}vel Durov`, ADMINS).kind, "confusable");
  assert.equal(tl.impersonates("b1nance", ADMINS).kind, "confusable");
  assert.equal(tl.impersonates("binanсe", ADMINS).kind, "confusable"); // Cyrillic с
});

test("impersonates: separator", () => {
  assert.equal(tl.impersonates("bin_ance", ADMINS).kind, "separator");
  assert.equal(tl.impersonates("b.i.n.a.n.c.e", ADMINS).kind, "separator");
  assert.equal(tl.impersonates("PavelDurov", ADMINS).kind, "separator");
});

test("impersonates: affix", () => {
  for (const name of ["binance_support", "Official Binance", "real_binance_24", "binancesupportteam", "TheBinanceAdmin"]) {
    assert.deepEqual(tl.impersonates(name, ADMINS), { protected: "binance", kind: "affix" }, name);
  }
  assert.equal(tl.impersonates("targa_admin_support", ADMINS).protected, "@targa_admin");
});

test("impersonates: affix with lookalike letters", () => {
  assert.equal(tl.impersonates("b1nance_supp0rt", ADMINS).kind, "affix");
  assert.equal(tl.impersonates(`bin${CYR_A}nce-official`, ADMINS).kind, "affix");
});

test("impersonates: typo is opt-in", () => {
  assert.equal(tl.impersonates("binnance", ADMINS), null);
  assert.equal(tl.impersonates("binnance", ADMINS, { maxDistance: 1 }).kind, "typo");
  assert.equal(tl.impersonates("abc", ["abd"], { maxDistance: 1 }), null); // too short
});

test("impersonates: unrelated names", () => {
  for (const name of ["alice", "support", "official", "", "@", "balance", "finance team"]) {
    assert.equal(tl.impersonates(name, ADMINS), null, name);
  }
});

test("impersonates: custom affixes", () => {
  assert.equal(tl.impersonates("binance_vip", ADMINS), null);
  assert.equal(tl.impersonates("binance_vip", ADMINS, { affixes: ["vip"] }).kind, "affix");
  assert.equal(tl.impersonates("binance_support", ADMINS, { affixes: ["vip"] }), null);
});

test("impersonates: exact match wins over typo", () => {
  assert.deepEqual(tl.impersonates("binance_support", ["binanse", "binance"], { maxDistance: 1 }), {
    protected: "binance",
    kind: "affix",
  });
});

test("capital i spoof", () => {
  // UTS #39 makes the capital I, not the lower-case i, confusable with l.
  assert.ok(tl.isLookalikeDomain("paypaI.com", "paypal.com"));
  assert.ok(tl.isLookalikeDomain("teIegram.org", "telegram.org"));
  // Upper-case letters elsewhere in the name still get their own mapping.
  assert.ok(tl.isLookalikeDomain("TEIEGRAM.ORG", "telegram.org"));
  assert.ok(tl.isLookalikeDomain("teIegraM.org", "telegram.org"));
  assert.ok(tl.isLookalikeDomain("telegram.org", "TEIEGRAM.ORG"));
  assert.ok(!tl.isLookalikeDomain("TELEGRAM.ORG", "telegram.org"));
  assert.ok(tl.isLookalikeDomain("PayPaI.com", "paypal.com"));
  assert.ok(!tl.isLookalikeDomain("PAYPAL.COM", "paypal.com"));
});

test("ideographic and fullwidth dots", () => {
  assert.ok(tl.isLookalikeDomain("telegrarn。org", "telegram.org"));
  assert.ok(tl.isLookalikeDomain("telegrarn．org", "telegram.org"));
  assert.ok(tl.isLookalikeDomain("xn--pypal-4ve｡com", "paypal.com"));
  assert.ok(!tl.isLookalikeDomain("telegram。org", "telegram.org"));
});

test("long names stay fast", () => {
  const words = ["the", "bot", "ceo", "mod"];
  const junk = Array.from({ length: 400 }, (_, i) => words[(i * 7 + (i >> 2)) % 4]).join("");
  const start = performance.now();
  assert.equal(tl.impersonates(junk, ["binance"], { maxDistance: 2 }), null);
  assert.deepEqual({ ...tl.impersonates(junk + "binance" + junk, ["binance"]) }, { protected: "binance", kind: "affix" });
  assert.deepEqual({ ...tl.impersonates(junk + "binanse" + junk, ["binance"], { maxDistance: 1 }) }, { protected: "binance", kind: "typo" });
  assert.ok(performance.now() - start < 1000);
});
