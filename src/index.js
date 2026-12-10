/**
 * Detect look-alike names and domains with public Unicode data.
 *
 * Built on Unicode Technical Standard #39 (Unicode Security Mechanisms):
 * confusable skeletons, script detection, mixed-script and whole-script
 * confusable checks. The JavaScript port of the Python package
 * `targa-lookalike`; both give the same answers.
 */

import * as data from "./data.js";

/** Unicode version of the bundled data. */
export const UNICODE_VERSION = data.UNICODE_VERSION;

// --- data tables, parsed once on first use ---------------------------------

const lazy = (make) => {
  let value;
  return () => (value ??= make());
};

const codePoints = (field) => String.fromCodePoint(...field.split(".").map((h) => parseInt(h, 16)));

/** "source:target.target,..." -> Map of character -> string. */
const charMap = (packed) => {
  const map = new Map();
  for (const entry of packed.split(",")) {
    const [src, dst] = entry.split(":");
    map.set(String.fromCodePoint(parseInt(src, 16)), codePoints(dst));
  }
  return map;
};

/** "lo-hi:value,..." -> sorted ranges with a binary-search lookup. */
const rangeMap = (packed, value) => {
  const los = [];
  const his = [];
  const values = [];
  for (const entry of packed.split(",")) {
    const [span, v] = entry.split(":");
    const [lo, hi] = span.split("-");
    los.push(parseInt(lo, 16));
    his.push(parseInt(hi ?? lo, 16));
    values.push(value(v));
  }
  return (cp) => {
    let a = 0;
    let b = los.length - 1;
    while (a <= b) {
      const mid = (a + b) >> 1;
      if (cp < los[mid]) b = mid - 1;
      else if (cp > his[mid]) a = mid + 1;
      else return values[mid];
    }
    return undefined;
  };
};

const confusables = lazy(() => charMap(data.CONFUSABLES));
const caseFolding = lazy(() => charMap(data.CASE_FOLDING));
const ignorable = lazy(() => rangeMap(data.DEFAULT_IGNORABLE, () => true));
const scriptTable = lazy(() => rangeMap(data.SCRIPTS, (v) => data.SCRIPT_NAMES[Number(v)]));
const extensionTable = lazy(() =>
  rangeMap(data.SCRIPT_EXTENSIONS, (v) => v.split(".").map((i) => data.SCRIPT_NAMES[Number(i)])),
);

const isDefaultIgnorable = (ch) => ignorable()(ch.codePointAt(0)) === true;

/** Script property by long name, "Unknown" when unassigned. */
const scriptOf = (ch) => scriptTable()(ch.codePointAt(0)) ?? "Unknown";

/** Script_Extensions as long names; falls back to the Script property. */
const scriptExtensions = (ch) => extensionTable()(ch.codePointAt(0)) ?? [scriptOf(ch)];

/** Full Unicode case folding, so "PAVEL", "pavel" and "Straße"/"STRASSE" fall together. */
const casefold = (s) => {
  const table = caseFolding();
  let out = "";
  for (const ch of s) out += table.get(ch) ?? ch;
  return out;
};

// Characters in these scripts are shared by many writing systems and never
// decide which script a string is written in.
const NEUTRAL = new Set(["Common", "Inherited"]);
const decides = (script) => !NEUTRAL.has(script) && script !== "Unknown";

// UTS #39 section 5.1: Han, Hiragana, Katakana, Hangul and Bopomofo are
// written together in Chinese, Japanese and Korean, so they are augmented with
// the writing systems that combine them.
const AUGMENT = {
  Han: ["Han_with_Bopomofo", "Japanese", "Korean"],
  Hiragana: ["Japanese"],
  Katakana: ["Japanese"],
  Hangul: ["Korean"],
  Bopomofo: ["Han_with_Bopomofo"],
};

// --- UTS #39 -----------------------------------------------------------------

/**
 * The UTS #39 skeleton of `s`.
 *
 * Two strings that look alike share a skeleton. The steps follow the
 * standard: NFD, drop default-ignorable characters (zero-width spaces and the
 * like), replace each character with its confusable prototype, NFD again.
 * The result is meant for comparison only, never for display.
 */
export function skeleton(s) {
  const table = confusables();
  let out = "";
  for (const ch of s.normalize("NFD")) {
    if (isDefaultIgnorable(ch)) continue;
    out += table.get(ch) ?? ch;
  }
  return out.normalize("NFD");
}

/**
 * True when `a` and `b` have the same skeleton, so they can pass for each other.
 *
 * Following UTS #39, identical strings count as confusable; check `a !== b`
 * yourself when you are looking for an imitation. With `ignoreCase: true`
 * both strings are case-folded first, so "PAVEL" also matches "pavel".
 */
export function isConfusable(a, b, { ignoreCase = false } = {}) {
  if (ignoreCase) {
    a = casefold(a);
    b = casefold(b);
  }
  return skeleton(a) === skeleton(b);
}

/**
 * Scripts used in `s`, by Unicode long name ("Latin", "Cyrillic", ...).
 *
 * Characters shared across scripts (digits, punctuation, spaces, combining
 * marks) are left out, as are unassigned code points.
 */
export function scripts(s) {
  const found = new Set();
  for (const ch of s) {
    const sc = scriptOf(ch);
    if (decides(sc)) found.add(sc);
  }
  return found;
}

/** Augmented script set of one character, or null when it fits any script. */
function augmented(ch) {
  const ext = scriptExtensions(ch);
  if (ext.some((sc) => NEUTRAL.has(sc)) || (ext.length === 1 && ext[0] === "Unknown")) return null;
  const out = new Set(ext);
  for (const sc of ext) for (const extra of AUGMENT[sc] ?? []) out.add(extra);
  return out;
}

/**
 * True when `s` mixes scripts that are not normally written together.
 *
 * Uses the UTS #39 resolved script set: "Pаvel" with a Cyrillic "а" is mixed,
 * while Japanese text that combines Han, Hiragana and Katakana is not.
 * Digits and punctuation never make a string mixed. A string mixing whole
 * words from two scripts ("Telegram Телеграм") is mixed too; split on spaces
 * first if you want to check word by word.
 */
export function mixedScript(s) {
  let resolved = null;
  for (const ch of s) {
    const aug = augmented(ch);
    if (aug === null) continue;
    if (resolved === null) resolved = aug;
    else for (const sc of resolved) if (!aug.has(sc)) resolved.delete(sc);
    if (resolved.size === 0) return true;
  }
  return false;
}

/** Prototype string -> scripts that have a character (or the prototype itself) drawn that way. */
const lookalikeScripts = lazy(() => {
  const groups = new Map();
  const add = (proto, text) => {
    const sc = scripts(text);
    if (sc.size !== 1) return;
    let group = groups.get(proto);
    if (!group) groups.set(proto, (group = new Set()));
    for (const name of sc) group.add(name);
  };
  for (const [src, proto] of confusables()) {
    add(proto, src);
    add(proto, proto);
  }
  return groups;
});

/**
 * Other scripts in which every letter of `s` has a look-alike.
 *
 * "аре" written in Cyrillic returns Set {"Latin"}: the whole word can be faked
 * with Cyrillic letters only, so a mixed-script check alone would not catch
 * it. Returns an empty set when no other script can imitate the whole string,
 * or when `s` has no letters. This is a per-character approximation of the
 * UTS #39 whole-script test; it does not prove that any particular word in
 * the other script exists.
 */
export function wholeScriptConfusables(s) {
  const groups = lookalikeScripts();
  const table = confusables();
  let candidates = null;
  for (const ch of s.normalize("NFD")) {
    if (isDefaultIgnorable(ch)) continue;
    const sc = scriptOf(ch);
    if (!decides(sc)) continue;
    const here = new Set(groups.get(table.get(ch) ?? ch));
    here.add(sc);
    if (candidates === null) candidates = here;
    else for (const name of candidates) if (!here.has(name)) candidates.delete(name);
    if (candidates.size === 0) return new Set();
  }
  const out = candidates ?? new Set();
  for (const own of scripts(s)) out.delete(own);
  return out;
}

// --- domains -----------------------------------------------------------------

// What Python's str.strip() removes, so both ports trim the same characters.
const SPACE = "\\t\\n\\v\\f\\r\\x1c-\\x1f \\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000";
const TRIM = new RegExp(`^[${SPACE}]+|[${SPACE}]+$`, "g");
const strip = (s) => s.replace(TRIM, "");

/** Decode one punycode label body (RFC 3492); throws on malformed input. */
function punycodeDecode(input) {
  const base = 36;
  const out = [];
  const cut = input.lastIndexOf("-");
  for (let k = 0; k < Math.max(cut, 0); k++) {
    const code = input.charCodeAt(k);
    if (code >= 0x80) throw new RangeError("not basic");
    out.push(code);
  }
  let n = 128;
  let i = 0;
  let bias = 72;
  for (let pos = cut + 1; pos < input.length; ) {
    const start = i;
    for (let w = 1, k = base; ; k += base) {
      if (pos >= input.length) throw new RangeError("truncated");
      const c = input.charCodeAt(pos++);
      const digit = c >= 48 && c < 58 ? c - 22 : c >= 65 && c < 91 ? c - 65 : c >= 97 && c < 123 ? c - 97 : base;
      if (digit >= base) throw new RangeError("bad digit");
      i += digit * w;
      const t = k <= bias ? 1 : k >= bias + 26 ? 26 : k - bias;
      if (digit < t) break;
      w *= base - t;
    }
    const size = out.length + 1;
    let delta = start === 0 ? Math.floor((i - start) / 700) : (i - start) >> 1;
    delta += Math.floor(delta / size);
    let k = 0;
    for (; delta > 455; k += base) delta = Math.floor(delta / 35);
    bias = k + Math.floor((36 * delta) / (delta + 38));
    n += Math.floor(i / size);
    i %= size;
    if (n > 0x10ffff) throw new RangeError("overflow");
    out.splice(i++, 0, n);
  }
  return String.fromCodePoint(...out);
}

// Label separators that host parsing (UTS #46) reads as ".".
const DOTS = /[\u3002\uff0e\uff61]/g;

function host(domain, fold = true) {
  let name = strip(domain).replace(DOTS, ".").replace(/\.+$/, "");
  if (fold) name = casefold(name);
  return name
    .split(".")
    .map((label) => {
      if (label.slice(0, 4).toLowerCase() !== "xn--") return label;
      try {
        return punycodeDecode(label.slice(4));
      } catch {
        return label;
      }
    })
    .join(".");
}

// "I" and "l" are confusable only before lower-casing ("i" is not "l").
// The as-written key takes the skeleton again after lower-casing, so an
// upper-case letter whose lower-case form has a mapping ("M" -> "m" -> "rn")
// still gets it: "TEIEGRAM.ORG" matches "telegram.org".
const domainKeys = (domain) =>
  new Set([skeleton(host(domain)), skeleton(casefold(skeleton(host(domain, false))))]);

/**
 * True when two different domain names look the same.
 *
 * A trailing dot is dropped, ideographic and fullwidth dots ("。") read as
 * ".", and punycode labels ("xn--...") are decoded before skeletons are
 * compared, so "telegrarn.org" matches "telegram.org" and
 * "xn--pypal-4ve.com" matches "paypal.com". Each host is compared both
 * lower-cased and as written (its skeleton lower-cased after), so
 * "paypaI.com" with a capital i matches "paypal.com". The same domain written
 * twice, in any case, returns false. Pass bare host names, not URLs.
 */
export function isLookalikeDomain(a, b) {
  if (host(a) === host(b)) return false;
  const ka = domainKeys(a);
  for (const k of domainKeys(b)) if (ka.has(k)) return true;
  return false;
}

// --- distance ----------------------------------------------------------------

/**
 * Edit distance between the skeletons of `a` and `b`.
 *
 * Counts insertions, deletions, substitutions and swaps of two adjacent
 * characters (optimal string alignment distance). 0 means confusable; small
 * numbers catch typo look-alikes such as "telgram". Where to draw the line
 * is up to you.
 */
export function skeletonDistance(a, b) {
  return osa(skeleton(a), skeleton(b));
}

function osa(a, b) {
  const x = [...a];
  const y = [...b];
  let prev2 = [];
  let prev = Array.from({ length: y.length + 1 }, (_, j) => j);
  for (let i = 1; i <= x.length; i++) {
    const cur = [i];
    for (let j = 1; j <= y.length; j++) {
      const cost = x[i - 1] === y[j - 1] ? 0 : 1;
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && x[i - 1] === y[j - 2] && x[i - 2] === y[j - 1]) {
        cur[j] = Math.min(cur[j], prev2[j - 2] + 1);
      }
    }
    prev2 = prev;
    prev = cur;
  }
  return prev[y.length];
}

// --- impersonation -----------------------------------------------------------

/** Words imitators add around a name: "binance_support", "official_binance". */
export const DEFAULT_AFFIXES = Object.freeze([
  "support", "official", "admin", "administrator", "help", "helpdesk",
  "helper", "team", "real", "the", "mod", "moderator", "service",
  "care", "desk", "staff", "agent", "manager", "ceo", "owner", "founder",
  "customer", "customercare", "assistance", "assist", "verify",
  "verified", "security", "recovery", "claim", "airdrop", "bot",
]);

const plain = (s) => casefold(strip(s).replace(/^@+/, ""));

/**
 * Comparison key: case-folded skeleton, so "0"/"O"/"o" fall together.
 *
 * One step past UTS #39: "l" is folded into "i", because a digit one, a
 * lowercase L and a capital i stand in for each other in handles ("b1nance").
 */
const fold = (s) => casefold(skeleton(casefold(s))).replaceAll("l", "i");

/** `s` without separators (underscores, dots, spaces, dashes, emoji...). */
const squash = (s) => s.replace(/[^\p{L}\p{N}]/gu, "");

/**
 * `key` and everything left of it after taking affixes off either end.
 *
 * Each such core is key[i:j] (in code points), where key[:i] and key[j:] are
 * runs of affixes and i < j. Only those positions are kept: listing every
 * core would take time cubic in the length of `key`.
 */
class Cores {
  constructor(key, affixKeys) {
    const k = [...key];
    const affixes = affixKeys.map((a) => [...a]);
    const at = (a, i) => a.every((ch, n) => k[i + n] === ch);
    const n = k.length;
    const starts = new Set([0]);
    for (const todo = [0]; todo.length; ) {
      const i = todo.pop();
      for (const a of affixes) {
        const next = i + a.length;
        if (next < n && !starts.has(next) && at(a, i)) {
          starts.add(next);
          todo.push(next);
        }
      }
    }
    const ends = new Set([n]);
    for (const todo = [n]; todo.length; ) {
      const j = todo.pop();
      for (const a of affixes) {
        const next = j - a.length;
        if (next > 0 && !ends.has(next) && at(a, next)) {
          ends.add(next);
          todo.push(next);
        }
      }
    }
    this.key = k;
    this.starts = n ? [...starts].sort((x, y) => x - y) : [];
    this.ends = ends;
  }

  has(core) {
    const c = [...core];
    return this.starts.some((i) => this.ends.has(i + c.length) && c.every((ch, m) => this.key[i + m] === ch));
  }

  /** A core 1 to `maxDistance` edits from `word`; only cores whose length is
   * within `maxDistance` of it can be. */
  near(word, maxDistance) {
    const size = [...word].length;
    for (const i of this.starts) {
      for (let j = Math.max(i + 1, i + size - maxDistance); j <= i + size + maxDistance; j++) {
        if (!this.ends.has(j)) continue;
        const d = osa(this.key.slice(i, j).join(""), word);
        if (d > 0 && d <= maxDistance) return true;
      }
    }
    return false;
  }
}

/**
 * Does `name` pass for one of the `protectedNames`?
 *
 * For Telegram-style handles and display names: pass the name of a new member
 * (or of whoever just messaged) and the names you protect, such as your
 * admins or your brand. Returns `{ protected, kind }`, or `null`.
 *
 * Checked in this order, for each protected name:
 *
 * - "identical": the same name, ignoring case and a leading "@". Only
 *   reported with `identical: true`; use it for display names, where you
 *   already know the account is a different one.
 * - "confusable": look-alike characters ("Pаvel" with a Cyrillic "а",
 *   "b1nance", "telegrarn").
 * - "separator": the same name with separators added or removed
 *   ("bin_ance", "b.i.n.a.n.c.e").
 * - "affix": the name with digits or words such as "support", "official" or
 *   "admin" around it ("binance_support", "real_binance_24"). Pass your own
 *   `affixes` to replace DEFAULT_AFFIXES.
 * - "typo": within `maxDistance` edits after all of the above ("binnance").
 *   Off by default; only names of five characters or more are compared,
 *   because short names collide with ordinary words.
 *
 * The function compares strings. It does not know who really owns a name:
 * compare account ids yourself before acting on a match.
 */
export function impersonates(name, protectedNames, { identical = false, maxDistance = 0, affixes } = {}) {
  const cand = plain(name);
  if (!cand) return null;
  const affixKeys = [...new Set([...(affixes ?? DEFAULT_AFFIXES)].filter(Boolean).map(fold))];
  const candFold = fold(cand);
  const squashed = squash(cand);
  const candSq = fold(squashed);
  const cores = [...new Set([squashed, squashed.replace(/^[0-9]+|[0-9]+$/g, "")])].map((v) => new Cores(fold(v), affixKeys));
  let typo = null;
  for (const original of protectedNames) {
    const prot = plain(original);
    if (!prot) continue;
    if (cand === prot) {
      if (identical) return match(original, "identical");
      continue;
    }
    if (candFold === fold(prot)) return match(original, "confusable");
    const protSq = fold(squash(prot));
    if (!protSq) continue;
    if (candSq === protSq) return match(original, "separator");
    if (cores.some((c) => c.has(protSq))) return match(original, "affix");
    if (typo === null && maxDistance > 0 && [...protSq].length >= 5) {
      if (cores.some((c) => c.near(protSq, maxDistance))) typo = match(original, "typo");
    }
  }
  return typo;
}

const match = (protectedName, kind) => Object.freeze({ protected: protectedName, kind });
