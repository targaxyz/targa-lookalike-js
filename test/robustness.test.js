// Inputs built to be slow or odd, for the protected list (the cases of the
// Rust crate's tests/robustness.rs). Every check must return quickly and
// never throw.
import assert from "node:assert/strict";
import { test } from "node:test";

import { Protected, REASON_CODES, registrableDomain } from "targa-lookalike";

const BUDGET_MS = 20_000;

function timed(what, f) {
  const start = performance.now();
  f();
  const took = performance.now() - start;
  assert.ok(took < BUDGET_MS, `${what} took ${Math.round(took)} ms`);
}

function checkAll(list, candidate) {
  for (const detail of [list.nameDetail(candidate), list.usernameDetail(candidate), list.domainDetail(candidate)]) {
    if (!detail) continue;
    assert.ok(detail.score >= 0 && detail.score <= 1);
    assert.ok(detail.reasons.length > 0);
    assert.ok(REASON_CODES.includes(detail.mainReason()));
  }
  registrableDomain(candidate);
}

const ODD = [
  "", " ", "@", "@@@@", ".", "...", "a.", ".a", "xn--", "xn--.com", "xn--a.xn--b.xn--c", "XN--é.com",
  "xn--99999999999999999999999999999999999999999999999999.com", "xn--099ba.com", "\0", "\0.com",
  "\u{10ffff}", "​​", "‍", "́́́", "á́́️",
  "ﷺ", "ﷺ.ﷺ", "ǅİßẞﬃ", "。．｡", "0123456789", "1",
  "l", "I", "rn", "cl", "vv", "rnrnrnrn", "-", "--", "a-", "-a-", "a--b.com", "://", "http://",
  "http://@", "http://@/", "http://a@b@c.com:99999999999999999999/", "http://[", "[::1]", "1.2.3.4",
  "a.b.c.d.e.f.g.h.i.j.k.l.m.n.o.p.com", "com", "co.uk", "*.ck", "!www.ck", "www.ck", "github.io",
  "a b.com", "a\tb", "‮moc.elpmaxe", "\u{1f468}‍\u{1f469}‍\u{1f467}", "李⼩龙",
  "अमित", "علی‌رضا",
  // Lone surrogates, which only JavaScript strings can hold.
  "\ud800", "a\udc00b", "\udbff\udbff.com",
];

test("protected lists take odd inputs", () => {
  const lists = [
    new Protected(ODD),
    new Protected(ODD).identical(true).maxTypoDistance(2).affixes(ODD).allow(ODD),
    new Protected(["binance", "Pavel Durov", "acme.com", "amazon.co.uk", "例子.中国"])
      .identical(true)
      .maxTypoDistance(2),
    new Protected([]),
    new Protected(["a"]).affixes([]).maxTypoDistance(0),
  ];
  timed("odd inputs", () => {
    for (const list of lists) {
      for (const a of ODD) {
        checkAll(list, a);
        for (const b of ODD) {
          checkAll(list, `${a}${b}`);
          checkAll(list, `${a}binance${b}`);
          checkAll(list, `${a}.acme.com.${b}`);
        }
      }
    }
  });
});

test("protected lists handle every character", () => {
  const list = new Protected(["binance", "a", "acme.com"]).maxTypoDistance(2);
  timed("every character", () => {
    // Every character of the Basic Multilingual Plane, every fifth above it.
    for (let cp = 0; cp <= 0x10ffff; cp += cp < 0x10000 ? 1 : 5) {
      const ch = String.fromCodePoint(cp);
      // One character changes a name in a small number of ways.
      const detail = list.nameDetail(`bin${ch}ance`);
      if (detail) assert.ok(detail.reasons.length <= 4, `U+${cp.toString(16)}`);
      if (cp % 16 === 0) {
        list.usernameDetail(ch);
        list.domainDetail(`bin${ch}ance.com`);
      }
    }
  });
});

test("protected checks are bounded on long and hostile input", () => {
  const n = 200_000;
  const r = (s, k) => s.repeat(k);
  const hostile = [
    r("a", n),
    r("1", n), // every position starts and ends a run of digits
    r("the", n / 3), // every third position ends an affix
    r("supportofficialteam", Math.floor(n / 19)),
    r("ﷺ", Math.floor(n / 3)), // 18 key characters each
    r("́", n),
    r("​", n),
    r("m​", n / 2),
    r("rn", n / 2),
    r("b1nance", Math.floor(n / 7)),
    r("binance_", n / 8),
    r(".", n),
    r("a.", n / 2),
    r("-a", n / 2),
    `http://${r("a@", n / 2)}`,
    `http://${r("acme.com.", 20)}/`,
    `https://acme.com/${r("a", n)}`,
    `xn--${r("a", n)}.com`,
    `xn--${r("a", 100)}-${r("9", 100)}.com`,
    `${r("a.", 120)}.acme.com.evil.example`,
    `${r("1", 60)}binance${r("1", 60)}`,
    `${r("the", 20)}binanse${r("bot", 20)}`,
    // Separators and spaces that make a regular expression backtrack.
    `x${r(" ", n)}x`,
    r(" ", n),
    `${r(".", n)}x`,
    r("\ud800", n),
    r("\u{1f600}️", n / 2),
    r("[(", n / 2),
  ];
  const lists = [
    new Protected(["binance", "Pavel Durov", "acme.com", "a", "aa", "aaaaaaaa"]).maxTypoDistance(2),
    new Protected(["binance", "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaab"])
      .affixes(["a", "aa", "aaa", "1", "the", "t", "h", "e"])
      .maxTypoDistance(2)
      .identical(true),
    new Protected(hostile),
  ];
  timed("hostile candidates", () => {
    for (const list of lists) {
      for (const s of hostile) {
        for (let k = 0; k < 5; k++) checkAll(list, s);
      }
    }
  });
});

test("checking does not slow down with the length of the list", () => {
  // 60,000 distinct names, six to sixteen letters, and their domains.
  let state = 7;
  const next = (k) => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    return (state >>> 16) % k;
  };
  const names = [];
  for (let i = 0; i < 60_000; i++) {
    let name = "";
    for (let k = 6 + next(10); k > 0; k--) name += String.fromCharCode(97 + next(26));
    name += String(i);
    if (i % 3 === 0) name += ".com";
    names.push(name);
  }
  names.push("binance", "acme.com");
  const candidates = [
    "b1nance_support",
    "bіnance",
    "binanse",
    "official.binance.team",
    "someone_else_entirely",
    "acme-careers.net",
    "acme.com.evil.example",
    "unrelated-domain.example",
  ];
  let list;
  timed("building a list of 60,000", () => {
    list = new Protected(names).maxTypoDistance(2);
  });
  assert.equal(list.size, names.length);
  timed("8,000 checks against 60,000 entries", () => {
    for (let k = 0; k < 1_000; k++) for (const c of candidates) checkAll(list, c);
  });
  assert.equal(list.checkUsername("b1nance_support").value, "binance");
  assert.equal(list.checkUsername("binanse").value, "binance");
  assert.equal(list.checkDomain("acme-careers.net").value, "acme.com");
  assert.equal(list.checkUsername(names[10]), null);
});
