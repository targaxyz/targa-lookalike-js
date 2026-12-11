// The protected list: answers recorded from the Rust crate, the corpora that
// guard against false alarms, and the cases of the Rust crate's own tests.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { toRust } from "targa-finding";
import {
  Detail,
  Protected,
  PUBLIC_SUFFIX_LIST_VERSION,
  REASON_CODES,
  registrableDomain,
} from "targa-lookalike";

const json = (file) => JSON.parse(readFileSync(new URL(file, import.meta.url), "utf8"));
const vectors = json("./protected-vectors.json");

const detailOf = (list, mode, candidate) =>
  mode === "name" ? list.nameDetail(candidate) : mode === "username" ? list.usernameDetail(candidate) : list.domainDetail(candidate);

test(`same answers as the Rust crate (${vectors.cases.length} checks)`, () => {
  assert.equal(PUBLIC_SUFFIX_LIST_VERSION, vectors.public_suffix_list);
  const lists = vectors.lists.map((l) => new Protected(l.names, l.options));
  let found = 0;
  for (const [id, mode, candidate, want = null, score = null] of vectors.cases) {
    const label = JSON.stringify([vectors.lists[id].names.slice(0, 3), vectors.lists[id].options, mode, candidate]);
    const detail = detailOf(lists[id], mode, candidate);
    assert.deepEqual(detail && toRust(detail.toFinding()), want, label);
    if (detail) {
      found++;
      assert.ok(Math.abs(detail.score - score) <= 1e-9, `${label}: score ${detail.score}, Rust ${score}`);
      const check = mode === "name" ? "checkName" : mode === "username" ? "checkUsername" : "checkDomain";
      assert.deepEqual(lists[id][check](candidate), detail.toFinding(), label);
    }
  }
  assert.ok(found > 6000, `${found} findings`);
});

test(`registrableDomain gives the Rust answers (${vectors.registrable.length} inputs)`, () => {
  for (const [input, want] of vectors.registrable) {
    assert.equal(registrableDomain(input), want, JSON.stringify(input));
  }
});

// --- the corpora (tests/corpora.rs) ----------------------------------------------

const RANK = { low: 0, medium: 1, high: 2 };

function run(row) {
  const list = new Protected([row.protected]);
  const detail = detailOf(list, row.mode, row.candidate);
  if (!detail) return null;
  assert.ok(detail instanceof Detail);
  assert.ok(detail.score >= 0 && detail.score <= 1, JSON.stringify(row));
  assert.ok(detail.reasons.length > 0, JSON.stringify(row));
  for (const reason of detail.reasons) {
    assert.ok(REASON_CODES.includes(reason.code), JSON.stringify(row));
    assert.ok(reason.detail, JSON.stringify(row));
  }
  assert.equal(detail.protected, row.protected);
  return detail;
}

const modes = (rows) => ["name", "username", "domain"].map((m) => rows.filter((r) => r.mode === m).length);
const pct = (k, n) => `${((100 * k) / n).toFixed(1)}%`;

test("innocent pairs give no confident finding", () => {
  const rows = json("./data/innocent.json").pairs;
  assert.ok(rows.length >= 300 && modes(rows).every((n) => n >= 80));
  let [silent, low, known] = [0, 0, 0];
  const wrong = [];
  for (const row of rows) {
    const detail = run(row);
    const alarm = detail !== null && RANK[detail.confidence] >= RANK.medium;
    if (alarm !== ("known" in row)) wrong.push(`${JSON.stringify(row)} -> ${JSON.stringify(detail)}`);
    if (alarm) known++;
    else if (detail === null) silent++;
    else low++;
  }
  const n = rows.length;
  console.log(
    `innocent.json: ${n} pairs [${modes(rows)}]; no finding ${silent} (${pct(silent, n)}), ` +
      `low-confidence hint ${low} (${pct(low, n)}), medium or high ${known} (${pct(known, n)})`,
  );
  assert.deepEqual(wrong, []);
  assert.ok(known * 50 <= n, `${known} known false alarms`);
});

test("lookalikes are found with the expected reason", () => {
  const rows = json("./data/lookalikes.json").pairs;
  assert.ok(rows.length >= 300 && modes(rows).every((n) => n >= 80));
  let [found, reason, confident, known] = [0, 0, 0, 0];
  const wrong = [];
  for (const row of rows) {
    assert.ok(REASON_CODES.includes(row.reason));
    const detail = run(row);
    let ok = false;
    if (detail) {
      found++;
      assert.equal(detail.label, row.mode);
      if (RANK[detail.confidence] >= RANK.medium) confident++;
      ok = detail.mainReason() === row.reason;
    }
    if (ok) reason++;
    const expectedMiss = "known" in row;
    if (expectedMiss) known++;
    if (ok === expectedMiss) wrong.push(`${JSON.stringify(row)} -> ${JSON.stringify(detail)}`);
  }
  const n = rows.length;
  console.log(
    `lookalikes.json: ${n} pairs [${modes(rows)}]; found ${found} (${pct(found, n)}), with the expected ` +
      `main reason ${reason} (${pct(reason, n)}), at medium or high confidence ${confident} (${pct(confident, n)})`,
  );
  assert.deepEqual(wrong, []);
  assert.ok(known * 20 <= n, `${known} known misses`);
});

// --- the cases of tests/protected.rs ----------------------------------------------

const summary = (f) => f && [f.value, f.reasons[0].code, f.confidence];

test("findings have the shared shape", () => {
  const list = new Protected(["Pavel Durov", "binance", "acme.com"]);
  const all = [list.checkName("Pаvel Durov Support"), list.checkUsername("b1nance_"), list.checkDomain("acme-login.net")];
  all.forEach((finding, i) => {
    assert.equal(finding.kind, "lookalike");
    assert.equal(finding.label, ["name", "username", "domain"][i]);
    assert.equal(finding.span, undefined);
    assert.equal(finding.field, undefined);
    assert.deepEqual(Object.keys(finding), ["kind", "label", "value", "confidence", "reasons"]);
    const order = finding.reasons.map((r) => REASON_CODES.indexOf(r.code));
    assert.ok(order.every((o, k) => o >= 0 && (k === 0 || order[k - 1] < o)), String(order));
    for (const r of finding.reasons) assert.ok(r.detail.endsWith("."), r.detail);
  });
});

test("reasons name the characters", () => {
  const list = new Protected(["Pavel Durov"]);
  const finding = list.checkName("Pаvеl Durov");
  assert.equal(
    finding.reasons[0].detail,
    "Look-alike characters: Cyrillic а (U+0430) in place of Latin a, Cyrillic е (U+0435) in place of Latin e.",
  );
  assert.equal(finding.reasons[1].detail, "Letters of different scripts in one name: Cyrillic, Latin.");
  const detail = (name) => list.checkName(name).reasons[0].detail;
  assert.equal(detail("Pa\u200bvel Durov"), "Invisible characters inside the name: U+200B.");
  assert.equal(detail("Pave1 Durov"), "Digits in place of letters: digit 1 in place of Latin l.");
  assert.equal(detail("PaveI Durov"), "Letters that read alike: Latin I in place of Latin l.");
  assert.equal(detail("Pavel Durov Official Support"), "The words “official”, “support” added to the protected name.");
  assert.equal(detail("Pavel Duorv"), "One edit away from the protected name: “r” and “o” are swapped.");
  assert.equal(detail("P.a.v.e.l D.u.r.o.v"), "Separators moved or changed inside the name.");
  assert.equal(
    new Protected(["binance"]).checkUsername("b.i.n.a.n.c.e").reasons[0].detail,
    "Separators added inside the user name: “.”.",
  );
  assert.equal(
    new Protected(["telegram.org"]).checkDomain("telegrarn.org").reasons[0].detail,
    "Letters that read alike: “rn” in place of Latin m.",
  );
});

test("the first listed entry wins and the longest name is preferred", () => {
  let list = new Protected(["binance", "Binance Support", "binance.com"]);
  assert.equal(list.checkName("binance support"), null);
  assert.equal(list.checkName("Binance Support Team").value, "Binance Support");
  assert.equal(list.checkUsername("binance_team").value, "binance");
  const long = "x".repeat(500);
  list = new Protected(["binance", "BINANCE", "", "  ", "@", long]);
  assert.equal(list.size, 2);
  assert.equal(list.len(), 2);
  assert.equal(list.checkUsername("b1nance").value, "binance");
  assert.equal(list.checkUsername(long), null);
});

test("options, as methods and as constructor options", () => {
  const list = new Protected(["binance", "Pavel Durov"]);
  assert.equal(list.checkName("Pavel Durov"), null);
  assert.equal(list.checkUsername("@BINANCE"), null);
  assert.deepEqual(summary(list.checkUsername("binanse")), ["binance", "typo", "low"]);
  assert.equal(list.checkUsername("binansse"), null);

  const strict = list.identical(true).maxTypoDistance(0).affixes(["vip"]);
  const same = new Protected(["binance", "Pavel Durov"], { identical: true, maxTypoDistance: 0, affixes: ["vip"] });
  for (const s of [strict, same]) {
    assert.deepEqual(summary(s.checkName("PAVEL DUROV")), ["Pavel Durov", "identical", "medium"]);
    assert.equal(s.checkUsername("binanse"), null);
    assert.equal(s.checkUsername("binance_support"), null);
    assert.deepEqual(summary(s.checkUsername("binance_vip")), ["binance", "added_word", "medium"]);
    assert.deepEqual(summary(s.checkName("PavelDurov")), ["Pavel Durov", "separators", "medium"]);
  }
  // The methods return a new list; the one they are called on is unchanged.
  assert.deepEqual(summary(list.checkName("PavelDurov")), ["Pavel Durov", "separators", "low"]);
  assert.ok(list.checkUsername("binanse") !== null);

  const two = list.maxTypoDistance(9);
  assert.deepEqual(summary(two.checkName("Pavle Durow")), ["Pavel Durov", "typo", "low"]);
  assert.equal(two.checkUsername("binnansse"), null);
  assert.equal(new Protected(["binance"], { maxTypoDistance: Infinity }).checkUsername("binnanse")?.value, undefined);

  const allowed = list.allow(["Binance_Support", "@binance24"]);
  assert.equal(allowed.checkUsername("binance_support"), null);
  assert.equal(allowed.checkUsername("BINANCE24"), null);
  assert.ok(allowed.checkUsername("binance_supp0rt") !== null);
  assert.ok(allowed.checkUsername("binance25") !== null);
  assert.ok(list.checkUsername("binance_support") !== null);
  assert.equal(new Protected(["binance"], { allow: ["binance_support"] }).checkUsername("binance_support"), null);

  assert.throws(() => new Protected("binance"), TypeError);
  assert.throws(() => new Protected(["binance"], { maxTypoDistance: -1 }), TypeError);
  assert.throws(() => list.affixes("vip"), TypeError);
});

test("weak entries stay quiet", () => {
  const list = new Protected(["Anna", "Li", "joe", "Alex"]);
  for (const name of ["Anna Support", "anna_", "Anna24", "j0e", "Alex Official", "Li 2", "Ana"]) {
    const finding = list.checkName(name);
    assert.ok(finding === null || finding.confidence === "low", name);
  }
  assert.deepEqual(summary(list.checkName("Аnna")), ["Anna", "confusable_characters", "medium"]);
  assert.equal(list.checkName("Anno"), null);
  assert.equal(list.checkName("Alexx"), null);
});

test("capital I, small l and digit one", () => {
  const list = new Protected(["Ian", "paypal", "Bill Gates"]);
  assert.equal(list.checkName("Lan"), null);
  assert.equal(list.checkName("LAN"), null);
  assert.deepEqual(summary(list.checkName("lan")), ["Ian", "ascii_lookalike", "low"]);
  assert.deepEqual(summary(list.checkUsername("paypaI")), ["paypal", "ascii_lookalike", "high"]);
  assert.deepEqual(summary(list.checkUsername("paypa1")), ["paypal", "digit_substitution", "high"]);
  assert.deepEqual(summary(list.checkUsername("PAYPA1")), ["paypal", "digit_substitution", "high"]);
  assert.deepEqual(summary(list.checkName("BiII Gates")), ["Bill Gates", "ascii_lookalike", "high"]);
  assert.deepEqual(summary(list.checkName("B1ll Gates")), ["Bill Gates", "digit_substitution", "high"]);
  assert.deepEqual(summary(list.checkName("BlLL GATES")), ["Bill Gates", "ascii_lookalike", "high"]);
});

test("decoration is not a hidden character", () => {
  const list = new Protected(["Pavel Durov", "علیرضا"]);
  assert.deepEqual(summary(list.checkName("Pavel Durov 👨\u200d💻\ufe0f")), ["Pavel Durov", "separators", "low"]);
  const finding = list.checkName("علی\u200cرضا");
  assert.equal(finding.confidence, "low");
  assert.ok(!finding.reasons.some((r) => r.code === "invisible_characters"));
  assert.deepEqual(summary(list.checkName("Pavel Du\u200crov")), ["Pavel Durov", "invisible_characters", "high"]);
});

test("domains are judged by registrable domain", () => {
  const list = new Protected(["acme.co.uk", "https://www.example.org/about", "hr@example.net"]);
  assert.equal(list.checkDomain("acme.co.uk"), null);
  assert.equal(list.checkDomain("jobs.eu.acme.co.uk"), null);
  assert.equal(list.checkDomain("HTTPS://Example.ORG:443/x?y#z"), null);
  assert.equal(list.checkDomain("mail.example.net"), null);
  assert.deepEqual(summary(list.checkDomain("acme.ltd.uk")), ["acme.co.uk", "tld_swap", "low"]);
  assert.deepEqual(summary(list.checkDomain("acme.co.uk.example.com")), ["acme.co.uk", "brand_in_subdomain", "high"]);
  assert.deepEqual(summary(list.checkDomain("example-careers.com")), ["https://www.example.org/about", "combined_domain", "medium"]);
  assert.equal(registrableDomain("a.b.test.ck"), "b.test.ck");
  assert.equal(registrableDomain("a.www.ck"), "www.ck");
  assert.equal(registrableDomain("https://login.acme.co.uk/x"), "acme.co.uk");
  assert.equal(registrableDomain("www.xn--pypal-4ve.com"), "pаypal.com");
  assert.equal(registrableDomain("team.github.io"), "team.github.io");
  for (const input of ["", "acme", "10.0.0.1", "http://[2001:db8::1]/", "a b.com", "...", "@", "co.uk", "192.168.0.1"]) {
    assert.equal(list.checkDomain(input), null, input);
    assert.equal(registrableDomain(input), null, input);
  }
});

test("a name entry does not claim domains", () => {
  let list = new Protected(["Binance", "Pavel Durov"]);
  assert.equal(list.checkDomain("binance.com"), null);
  assert.equal(list.checkDomain("binance.io"), null);
  assert.equal(list.checkDomain("pavel-durov.com"), null);
  assert.deepEqual(summary(list.checkDomain("b1nance.com")), ["Binance", "digit_substitution", "high"]);
  assert.deepEqual(summary(list.checkDomain("binance-airdrop.com")), ["Binance", "combined_domain", "medium"]);
  list = new Protected(["john.smith"]);
  assert.equal(list.checkUsername("john.smith"), null);
  assert.equal(list.checkDomain("john.smith"), null);
});

test("internationalized domains show both forms", () => {
  const list = new Protected(["paypal.com", "bücher.de"]);
  for (const input of ["xn--pypal-4ve.com", "pаypal.com", "XN--PYPAL-4VE.COM"]) {
    const finding = list.checkDomain(input);
    assert.equal(finding.reasons[0].code, "confusable_characters", input);
    const punycode = finding.reasons[finding.reasons.length - 1];
    assert.equal(punycode.code, "punycode");
    assert.equal(punycode.detail, "Internationalized domain name: it reads as pаypal.com and is encoded as xn--pypal-4ve.com.");
  }
  assert.equal(list.checkDomain("xn--bcher-kva.de"), null);
  assert.equal(list.checkDomain("BÜCHER.de"), null);
  assert.deepEqual(summary(list.checkDomain("bucher.de")), ["bücher.de", "accent_marks", "medium"]);
});

test("scores rank closer copies higher", () => {
  const list = new Protected(["Pavel Durov", "acme.com"]);
  let score = (name) => list.nameDetail(name).score;
  assert.ok(score("Pаvel Durov") > score("Pave1 Durov"));
  assert.ok(score("Pave1 Durov") > score("Pavel Durov Support"));
  assert.ok(score("Pavel Durov Support") > score("Pave1 Durov Support"));
  assert.ok(score("Pavel Durrov") > score("Pavel Durrov Support"));
  score = (domain) => list.domainDetail(domain).score;
  assert.ok(score("acme.cm") > score("acme-login.com"));
  assert.ok(score("acme-login.com") > score("acme-anything.com"));
  assert.equal(list.nameDetail("Pаvel Durov").score, 0.95);
  assert.equal(new Protected(["binance"]).usernameDetail("b1nance_support").score, 0.65999997);
  for (const name of ["Pаvel Durov", "Pavel Durov Support Team Official 24"]) {
    const detail = list.nameDetail(name);
    assert.ok(detail.score > 0 && detail.score < 1);
    assert.equal(detail.mainReason(), detail.reasons[0].code);
    assert.deepEqual(detail.toFinding(), list.checkName(name));
  }
});

test("findings serialize as the Rust crate's do", () => {
  const finding = new Protected(["binance"]).checkUsername("b1nance");
  assert.equal(
    JSON.stringify(toRust(finding)),
    '{"kind":"lookalike","label":"username","value":"binance","confidence":"high","reasons":[{"code":"digit_substitution",' +
      '"detail":"Digits in place of letters: digit 1 in place of Latin i."}]}',
  );
});

test("the list, its constants and empty lists", () => {
  assert.equal(REASON_CODES.length, 17);
  assert.ok(Object.isFrozen(REASON_CODES));
  assert.ok(Protected.DEFAULT_AFFIXES.includes("support") && Protected.DEFAULT_AFFIXES.includes("careers"));
  assert.equal(Protected.DEFAULT_AFFIXES.length, 108);
  assert.match(PUBLIC_SUFFIX_LIST_VERSION, /^2026-12-08/);
  const empty = new Protected([]);
  assert.ok(empty.isEmpty());
  assert.equal(empty.size, 0);
  assert.equal(empty.checkName("anyone"), null);
  assert.equal(empty.checkDomain("anyone.com"), null);
  assert.ok(!new Protected(new Set(["a"])).isEmpty());
});

test("findings can be placed in a profile, as targa-profile does", () => {
  // targa-profile checks the display name, the username, link hosts and
  // e-mail domains, then sets span and field on the finding it gets back.
  const list = new Protected(["Example Support", "example.com"]);
  const hit = list.checkName("Examp1e Support");
  assert.equal(hit.value, "Example Support");
  hit.field = "display_name";
  assert.equal(list.checkName("Examp1e Support").field, undefined);
  assert.equal(list.checkDomain("examp1e.com").reasons[0].code, "digit_substitution");
  assert.equal(list.checkDomain("https://example.com@evil.example/x").reasons[0].code, "brand_in_userinfo");
  assert.equal(list.checkUsername("examp1e_support").value, "Example Support");
  assert.equal(list.checkDomain("example.com"), null);
});

test("lone surrogates read as U+FFFD", () => {
  const list = new Protected(["binance\ud800", "acme.com"]);
  assert.equal(list.size, 2);
  assert.deepEqual(list.checkName("b1nance\ud800"), list.checkName("b1nance\ufffd"));
  assert.deepEqual(list.checkDomain("acme\udc00.com"), list.checkDomain("acme\ufffd.com"));
  assert.equal(registrableDomain("a\ud800.com"), "a\ufffd.com");
});
