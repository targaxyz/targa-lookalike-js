// The matcher behind Protected: comparison keys, the hashed index of
// protected entries, and the search for the entry a candidate copies.
//
// Every protected entry is stored under two comparison keys. A candidate is
// turned into the same kind of keys and looked up, so finding an exact,
// look-alike or separator match costs the same whatever the length of the
// list. Words and digits around a name are taken off the candidate, not tried
// per entry, and typos are found through an index of the keys with one or two
// letters deleted. Internal.

import { casefold, combiningClass, isAlnum, isDefaultIgnorable, isMark, prototype, scriptName } from "./unicode.js";

/** Longest candidate and longest protected entry, in characters. */
export const MAX_CHARS = 128;

/** Longest comparison key. */
const MAX_KEY = 512;

/** Typos are searched for keys of at most this many characters. */
const TYPO_MAX_KEY = 64;

/** At most this many entries are compared letter by letter per typo lookup. */
const TYPO_MAX_VERIFY = 64;

/** At most this many "name with words taken off" forms get a typo lookup. */
const TYPO_MAX_CORES = 8;

// How a string is read when its key is built.
export const FOLDED = 0; // case-folded first
export const VISUAL = 1; // as written: capital "I" is drawn like small "l"
export const CAPITALS = 2; // as written, but capital "I" and "L" are the letters they are
export const SHOUTED = 3; // capitals throughout: a small "l" stands for a capital "I"

// How a candidate matches an entry.
export const IDENTICAL = 0;
export const EXACT = 1;
export const AFFIX = 2;
export const TYPO = 3;

/** An affix step that is a digit; word steps are the word's index. */
export const DIGIT = -1;

const isAsciiCode = (c) => c < 0x80;

// --- characters ----------------------------------------------------------------

const NUMERIC = /\p{N}/u;
export const isNumeric = (ch) => NUMERIC.test(ch);

const eachFolded = (ch, f) => {
  const c = ch.codePointAt(0);
  if (isAsciiCode(c)) {
    f(c >= 65 && c <= 90 ? String.fromCharCode(c + 32) : ch);
    return;
  }
  const folded = casefold(ch);
  for (const x of folded) f(x);
};

const eachPrototype = (ch, f) => {
  const p = prototype(ch);
  if (p === undefined) f(ch);
  else for (const x of p) f(x);
};

/** Canonical decomposition of one character without its marks. */
const baseCache = new Map();
const eachBase = (ch, f) => {
  if (isAsciiCode(ch.codePointAt(0))) {
    f(ch);
    return;
  }
  let parts = baseCache.get(ch);
  if (parts === undefined) {
    parts = [];
    for (const part of ch.normalize("NFD")) {
      if (combiningClass(part) === 0 && !isDefaultIgnorable(part)) parts.push(part);
    }
    if (baseCache.size >= 1 << 14) baseCache.clear();
    baseCache.set(ch, parts);
  }
  for (const part of parts) f(part);
};

const LEET = { 3: "e", 4: "a", 5: "s", 7: "t", 8: "b" };
const leet = (ch, oneAsI) => (ch === "1" && oneAsI ? "i" : LEET[ch] ?? ch);

/** Key characters for one base character, drawn as written. */
function visual(ch, oneAsI, keepCapitalL, out) {
  eachPrototype(leet(ch, oneAsI), (q) => {
    if (q === "L" && keepCapitalL) {
      out.push("L");
      return;
    }
    eachFolded(q, (x) => {
      eachPrototype(x, (y) => {
        eachBase(y, (z) => {
          eachFolded(z, (c) => {
            if (isLetter(c)) out.push(c);
          });
        });
      });
    });
  });
}

/**
 * True for what a key is made of: letters and digits; characters of a script
 * that are drawn like one; and the marks that spell a word in its script.
 */
const letterCache = new Map();
export function isLetter(ch) {
  const c = ch.codePointAt(0);
  if (isAsciiCode(c)) return (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122);
  let known = letterCache.get(ch);
  if (known !== undefined) return known;
  if (isAlnum(ch)) known = true;
  else if (scriptName(ch) === null) known = false;
  else if (isMark(ch)) known = combiningClass(ch) === 0;
  else {
    const p = prototype(ch);
    known = p !== undefined && [...p].some(isAlnum);
  }
  if (letterCache.size >= 1 << 14) letterCache.clear();
  letterCache.set(ch, known);
  return known;
}

/** Two plain letters drawn like one. */
const pair = (a, b) => (a === "r" && b === "n" ? "m" : a === "v" && b === "v" ? "w" : a === "c" && b === "l" ? "d" : null);

/**
 * The comparison key of `chars` (an array of characters): separators, marks
 * and invisible characters dropped, every letter replaced by what it is drawn
 * like. Returns { key, src, last, digit, letters }.
 */
export function keyed(chars, reading, oneAsI) {
  const out = { key: [], src: [], last: [], digit: [], letters: 0 };
  const cache = pieceCaches[reading * 2 + (oneAsI ? 1 : 0)];
  const limit = Math.min(chars.length, 65535);
  for (let index = 0; index < limit; index++) {
    const ch = chars[index];
    let piece = cache.get(ch);
    if (piece === undefined) {
      piece = keyPiece(ch, reading, oneAsI);
      if (cache.size >= PIECE_CACHE) cache.clear();
      cache.set(ch, piece);
    }
    if (piece.chars.length === 0) continue;
    if (out.key.length + piece.chars.length > MAX_KEY) break;
    out.letters += 1;
    for (const c of piece.chars) {
      const n = out.key.length;
      const joined = n > 0 ? pair(out.key[n - 1], c) : null;
      if (joined !== null) {
        out.key[n - 1] = joined;
        out.last[n - 1] = index;
      } else {
        out.key.push(c);
        out.src.push(index);
        out.last.push(index);
        out.digit.push(piece.numeric);
      }
    }
  }
  return out;
}

// Key characters of one character, by reading and digit-one rule.
const PIECE_CACHE = 1 << 14;
const pieceCaches = Array.from({ length: 8 }, () => new Map());

/** The key characters of one character under a reading: { chars, numeric }. */
function keyPiece(ch, reading, oneAsI) {
  const piece = [];
  if (isLetter(ch)) {
    eachBase(ch, (b) => {
      switch (reading) {
        case FOLDED:
          eachFolded(b, (f) => visual(f, oneAsI, false, piece));
          break;
        case VISUAL:
          if (b === "L") piece.push("L");
          else visual(b, oneAsI, true, piece);
          break;
        default:
          if (b === "I") piece.push("i");
          else if (b === "L") piece.push("l");
          else if (reading === SHOUTED && b === "l") piece.push("i");
          else visual(b, oneAsI, false, piece);
      }
    });
  }
  return { chars: piece, numeric: piece.length > 0 && isNumeric(ch) };
}

// --- affixes -------------------------------------------------------------------

/** Affix words as compared, with the word as given for messages. */
export class Affixes {
  constructor(words = []) {
    this.keys = [];
    this.words = [];
    /** Affix ids by the first and by the last key character. */
    this.byFirst = new Map();
    this.byLast = new Map();
    const seen = new Set();
    for (const word of words) {
      const chars = [...casefold(String(word))].slice(0, MAX_CHARS);
      const key = keyed(chars, FOLDED, false).key;
      const joined = key.join("");
      if (key.length && !seen.has(joined)) {
        seen.add(joined);
        const id = this.keys.length;
        this.keys.push(key);
        this.words.push(chars.join(""));
        const first = key[0];
        const last = key[key.length - 1];
        if (!this.byFirst.has(first)) this.byFirst.set(first, []);
        this.byFirst.get(first).push(id);
        if (!this.byLast.has(last)) this.byLast.set(last, []);
        this.byLast.get(last).push(id);
      }
    }
  }
}

export const NO_AFFIXES = new Affixes();

const NONE = [];

/** Where a "name with affixes taken off" may start and end in a key. */
class Cores {
  constructor(cand, affixes) {
    const key = cand.key;
    const n = key.length;
    // starts[k]: [from, step] when key[..k] is a run of affixes.
    const starts = new Array(n + 1).fill(null);
    const ends = new Array(n + 1).fill(null);
    starts[0] = [0, DIGIT];
    ends[n] = [n, DIGIT];
    const at = (from, a) => {
      if (from < 0 || from + a.length > n) return false;
      for (let m = 0; m < a.length; m++) if (key[from + m] !== a[m]) return false;
      return true;
    };
    // Affix ids are tried in the order of the list, as the Rust crate does,
    // but only those that can match here.
    let todo = [0];
    while (todo.length) {
      const i = todo.pop();
      const reach = (k, step) => {
        if (k < n && starts[k] === null) {
          starts[k] = [i, step];
          todo.push(k);
        }
      };
      if (cand.digit[i]) {
        let k = i + 1;
        while (k < n && cand.src[k] === cand.src[i]) k++;
        reach(k, DIGIT);
      }
      for (const id of affixes.byFirst.get(key[i]) ?? NONE) {
        if (at(i, affixes.keys[id])) reach(i + affixes.keys[id].length, id);
      }
    }
    todo = [n];
    while (todo.length) {
      const j = todo.pop();
      const reach = (k, step) => {
        if (k > 0 && ends[k] === null) {
          ends[k] = [j, step];
          todo.push(k);
        }
      };
      if (cand.digit[j - 1]) {
        let k = j - 1;
        while (k > 0 && cand.src[k - 1] === cand.src[j - 1]) k--;
        reach(k, DIGIT);
      }
      for (const id of affixes.byLast.get(key[j - 1]) ?? NONE) {
        const a = affixes.keys[id];
        if (a.length < j && at(j - a.length, a)) reach(j - a.length, id);
      }
    }
    this.starts = starts;
    this.ends = ends;
    /** Positions where a core may start, and where one may end, ascending. */
    this.startList = [];
    this.endList = [];
    for (let i = 0; i < n; i++) if (starts[i] !== null) this.startList.push(i);
    for (let j = 1; j <= n; j++) if (ends[j] !== null) this.endList.push(j);
  }

  /** Every core but the whole key, as [start, end], by start then end. */
  pairs() {
    const n = this.starts.length - 1;
    const out = [];
    for (const i of this.startList) {
      for (const j of this.endList) if (j > i && !(i === 0 && j === n)) out.push([i, j]);
    }
    return out;
  }

  /** The affix steps before `start` and after `end`: [step, from, to] in reading order. */
  steps(start, end) {
    const before = [];
    let k = start;
    while (k > 0) {
      const s = this.starts[k];
      if (s === null) break;
      before.push([s[1], s[0], k]);
      k = s[0];
    }
    before.reverse();
    const after = [];
    const n = this.ends.length - 1;
    let j = end;
    while (j < n) {
      const e = this.ends[j];
      if (e === null) break;
      after.push([e[1], j, e[0]]);
      j = e[0];
    }
    return [before, after];
  }
}

// --- typo hashes -----------------------------------------------------------------

// Each key, and each form of it with one or two characters left out, is
// hashed twice with a polynomial hash modulo 2^32 (two bases, so 64 bits in
// all). Prefix and suffix hashes give every such form in constant time.
const BASES = [0x01000193, 0x5bd1e995];

/** Powers of a base, modulo 2^32, up to TYPO_MAX_KEY. */
const POWERS = BASES.map((base) => {
  const out = new Int32Array(TYPO_MAX_KEY + 2);
  out[0] = 1;
  for (let k = 1; k < out.length; k++) out[k] = Math.imul(out[k - 1], base);
  return out;
});

const scratch = () => ({ pre: new Int32Array(TYPO_MAX_KEY + 1), suf: new Int32Array(TYPO_MAX_KEY + 2) });
const SCRATCH = [scratch(), scratch()];
const CODES = new Int32Array(TYPO_MAX_KEY);

/**
 * Calls f(h1, h2) with the hashes of `key` (at most TYPO_MAX_KEY characters)
 * with up to `deletions` characters left out: the whole key first, then
 * without key[i] and, for two, without key[i] and key[j], for i < j in order.
 * `seed` keeps the two stored keys of an entry apart.
 */
function neighbourhood(seed, key, deletions, f) {
  const n = key.length;
  for (let k = 0; k < n; k++) CODES[k] = key[k].codePointAt(0);
  for (let b = 0; b < 2; b++) {
    const base = BASES[b];
    const { pre, suf } = SCRATCH[b];
    pre[0] = seed + 1 + b;
    for (let k = 0; k < n; k++) pre[k + 1] = (Math.imul(pre[k], base) + CODES[k]) | 0;
    suf[n] = 0;
    suf[n + 1] = 0;
    const pow = POWERS[b];
    for (let k = n - 1; k >= 0; k--) suf[k] = (Math.imul(CODES[k], pow[n - 1 - k]) + suf[k + 1]) | 0;
  }
  const [p1, p2] = [SCRATCH[0].pre, SCRATCH[1].pre];
  const [s1, s2] = [SCRATCH[0].suf, SCRATCH[1].suf];
  const [w1, w2] = POWERS;
  f(p1[n], p2[n]);
  if (deletions === 0) return;
  for (let i = 0; i < n; i++) {
    // Without key[i]: the prefix before it, shifted, plus the suffix after it.
    f((Math.imul(p1[i], w1[n - 1 - i]) + s1[i + 1]) | 0, (Math.imul(p2[i], w2[n - 1 - i]) + s2[i + 1]) | 0);
    if (deletions < 2) continue;
    for (let j = i + 1; j < n; j++) {
      // Without key[i] and key[j]: key[..i], key[i+1..j], key[j+1..].
      const m1 = (p1[j] - Math.imul(p1[i + 1], w1[j - i - 1])) | 0;
      const m2 = (p2[j] - Math.imul(p2[i + 1], w2[j - i - 1])) | 0;
      f(
        (Math.imul(p1[i], w1[n - 2 - i]) + Math.imul(m1, w1[n - 1 - j]) + s1[j + 1]) | 0,
        (Math.imul(p2[i], w2[n - 2 - i]) + Math.imul(m2, w2[n - 1 - j]) + s2[j + 1]) | 0,
      );
    }
  }
}

const bucketOf = (h1, h2, bits) => Math.imul(h1 ^ Math.imul(h2, 0x2c1b3c6d), 0x9e3779b1) >>> (32 - bits);

/** How many hashes `neighbourhood` gives for a key of `n` characters. */
const neighbours = (n, deletions) => 1 + (deletions >= 1 ? n : 0) + (deletions >= 2 ? (n * (n - 1)) / 2 : 0);

/**
 * (hash, item) pairs grouped by bucket. Pairs of one hash are found in the
 * order they were added, which is the order of the items.
 */
class TypoTable {
  /** `plan`: [seed, key, deletions, id] for every key to hash, in item order. */
  constructor(plan) {
    let capacity = 0;
    for (const [, key, deletions] of plan) capacity += neighbours(key.length, deletions);
    // Every hash once, in order; then a stable counting sort by bucket.
    const h1 = new Int32Array(capacity);
    const h2 = new Int32Array(capacity);
    const ids = new Uint32Array(capacity);
    let count = 0;
    for (const [seed, key, deletions, id] of plan) {
      neighbourhood(seed, key, deletions, (a, b) => {
        h1[count] = a;
        h2[count] = b;
        ids[count] = id;
        count++;
      });
    }
    this.bits = Math.max(1, Math.ceil(Math.log2(Math.max(count, 2))) - 1);
    const buckets = 1 << this.bits;
    const offsets = new Uint32Array(buckets + 1);
    const bucket = new Uint32Array(count);
    for (let k = 0; k < count; k++) {
      bucket[k] = bucketOf(h1[k], h2[k], this.bits);
      offsets[bucket[k] + 1]++;
    }
    for (let b = 0; b < buckets; b++) offsets[b + 1] += offsets[b];
    const next = offsets.slice(0, buckets);
    this.h1 = new Int32Array(count);
    this.h2 = new Int32Array(count);
    this.ids = new Uint32Array(count);
    for (let k = 0; k < count; k++) {
      const at = next[bucket[k]]++;
      this.h1[at] = h1[k];
      this.h2[at] = h2[k];
      this.ids[at] = ids[k];
    }
    this.offsets = offsets;
  }

  each(h1, h2, f) {
    const b = bucketOf(h1, h2, this.bits);
    for (let at = this.offsets[b], end = this.offsets[b + 1]; at < end; at++) {
      if (this.h1[at] === h1 && this.h2[at] === h2) f(this.ids[at]);
    }
  }
}

export function allowedEdits(letters, weak, max) {
  const byLength = letters <= 4 ? 0 : letters <= 9 ? 1 : 2;
  return weak ? 0 : Math.min(byLength, max);
}

// --- distance --------------------------------------------------------------------

/**
 * Distance from every prefix of `x` to the whole of `y`, capped: out[len] is
 * the optimal string alignment distance between x[..len] and y when at most
 * `limit`, and limit + 1 otherwise. Fills a band of 2 * limit + 1 cells per row.
 */
export function prefixDistances(x, y, limit) {
  const m = y.length;
  limit = Math.min(limit, Math.max(x.length, m));
  const over = limit + 1;
  let prev2 = new Array(m + 1).fill(over);
  let prev = new Array(m + 1).fill(over);
  let cur = new Array(m + 1).fill(over);
  for (let j = 0; j <= Math.min(limit, m); j++) prev[j] = j;
  const out = [prev[m]];
  for (let i = 1; i <= x.length; i++) {
    const lo = Math.max(i - limit, 0);
    const hi = Math.min(m, i + limit);
    if (lo > hi) {
      out.push(over);
      continue;
    }
    if (lo === 0) cur[0] = i;
    else cur[lo - 1] = over;
    for (let j = Math.max(lo, 1); j <= hi; j++) {
      const cost = x[i - 1] === y[j - 1] ? 0 : 1;
      let best = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && x[i - 1] === y[j - 2] && x[i - 2] === y[j - 1]) best = Math.min(best, prev2[j - 2] + 1);
      cur[j] = Math.min(best, over);
    }
    out.push(hi === m ? cur[m] : over);
    [prev2, prev, cur] = [prev, cur, prev2];
  }
  return out;
}

// --- the index -------------------------------------------------------------------

/** Which of the two stored keys a reading of the candidate is compared to. */
const slot = (reading) => (reading === VISUAL ? 1 : 0);

/** The hashed index of protected entries. */
export class Index {
  constructor() {
    this.items = [];
    /** Case-folded text -> item. */
    this.plain = new Map();
    /** Key -> items, one map per slot. */
    this.keys = [new Map(), new Map()];
    /** lens[n]: some key has n characters. */
    this.lens = [];
    /** Typo tables by the most edits they were built for. */
    this.typos = new Map();
  }

  /** Adds an entry unless the same text (ignoring case) is there already. */
  add(text, entry, weak) {
    const chars = [...text];
    if (chars.length === 0 || chars.length > MAX_CHARS) return;
    const plain = casefold(text);
    if (this.plain.has(plain)) return;
    const folded = keyed(chars, FOLDED, false);
    if (folded.key.length === 0) return;
    const vis = keyed(chars, VISUAL, false);
    const id = this.items.length;
    [folded.key, vis.key].forEach((key, s) => {
      const joined = key.join("");
      const list = this.keys[s].get(joined);
      if (list) list.push(id);
      else this.keys[s].set(joined, [id]);
      this.lens[key.length] = true;
    });
    this.items.push({
      weak: weak(plain, folded.letters),
      letters: folded.letters,
      // Strings, not arrays: a list can hold many entries.
      text,
      entry,
      keys: [folded.key.join(""), vis.key.join("")],
      keyLengths: [folded.key.length, vis.key.length],
    });
    this.plain.set(plain, id);
    this.typos.clear();
  }

  /** The typo table for typos of up to `max` edits, built on first use. */
  typoTable(max) {
    let built = this.typos.get(max);
    if (built) return built;
    let distance = 0;
    const plan = [];
    this.items.forEach((item, id) => {
      const allowed = allowedEdits(item.letters, item.weak, max);
      if (allowed === 0) return;
      item.keys.forEach((key, s) => {
        if (item.keyLengths[s] > TYPO_MAX_KEY || (s === 1 && key === item.keys[0])) return;
        distance = Math.max(distance, allowed);
        plan.push([s, [...key], allowed, id]);
      });
    });
    const table = new TypoTable(plan);
    built = { table, distance };
    this.typos.set(max, built);
    return built;
  }

  item(id) {
    return this.items[id];
  }

  /** The item with this text, ignoring case. */
  identical(plain) {
    return this.plain.get(plain);
  }

  lookup(reading, key) {
    const list = this.keys[slot(reading)].get(key);
    return list === undefined ? undefined : list[0];
  }

  /** The closest entry within its allowed number of edits of `key`: [item, distance]. */
  near(reading, key, max) {
    const { table, distance } = this.typoTable(max);
    if (key.length < 4 || key.length > TYPO_MAX_KEY || distance === 0) return null;
    const s = slot(reading);
    const seen = [];
    neighbourhood(s, key, Math.min(distance, max), (h1, h2) => {
      table.each(h1, h2, (id) => {
        if (seen.length < TYPO_MAX_VERIFY && !seen.includes(id)) seen.push(id);
      });
    });
    let best = null;
    for (const id of seen) {
      const item = this.item(id);
      const allowed = allowedEdits(item.letters, item.weak, max);
      const ds = prefixDistances(key, [...item.keys[s]], allowed);
      const d = ds[ds.length - 1];
      if (d >= 1 && d <= allowed && (best === null || d < best[1] || (d === best[1] && id < best[0]))) best = [id, d];
    }
    return best;
  }

  /** The entry `chars` copies, if any. `typos` is the most edits to look for; 0 skips typos. */
  search(chars, affixes, typos) {
    if (this.items.length === 0) return null;
    const plain = casefold(chars.join(""));
    const hit = (item, kind, reading, cand, start, end, distance) => ({
      item,
      kind,
      reading,
      cand,
      start,
      end,
      before: [],
      after: [],
      distance,
    });
    const hasOne = chars.includes("1");
    const shouted =
      chars.some((c) => c.length === 1 && c >= "A" && c <= "Z") && !chars.some((c) => c !== "l" && LOWERCASE.test(c));
    const capitals = shouted ? SHOUTED : CAPITALS;
    const readings = [];
    for (const [reading, oneAsI] of [
      [FOLDED, false],
      [VISUAL, false],
      [capitals, false],
      [VISUAL, true],
      [capitals, true],
    ]) {
      if (oneAsI && !hasOne) continue;
      const cand = keyed(chars, reading, oneAsI);
      const joined = cand.key.join("");
      const seen = readings.some(([r, , j]) => slot(r) === slot(reading) && j === joined);
      if (cand.key.length && !seen) readings.push([reading, cand, joined]);
    }
    const same = this.identical(plain);
    if (same !== undefined) {
      if (readings.length === 0) return null;
      const [reading, cand] = readings[0];
      return hit(same, IDENTICAL, reading, cand, 0, cand.key.length, 0);
    }
    for (const [reading, cand, joined] of readings) {
      const item = this.lookup(reading, joined);
      if (item !== undefined) return hit(item, EXACT, reading, cand, 0, cand.key.length, 0);
    }
    const cores = readings.map(([, cand]) => new Cores(cand, affixes));
    // The longest core that is an entry: the most specific match.
    let best = null;
    readings.forEach(([reading, cand, joined], at) => {
      // UTF-16 offset of each key character in `joined`.
      const offsets = [0];
      for (const c of cand.key) offsets.push(offsets[offsets.length - 1] + c.length);
      const core = cores[at];
      const n = cand.key.length;
      for (const i of core.startList) {
        for (const j of core.endList) {
          if (j <= i || (i === 0 && j === n)) continue;
          const len = j - i;
          if (!this.lens[len]) continue;
          if (best !== null && best[3] - best[2] > len) continue;
          const item = this.lookup(reading, joined.slice(offsets[i], offsets[j]));
          if (item !== undefined) {
            const blen = best === null ? -1 : best[3] - best[2];
            if (best === null || len > blen || (len === blen && item < best[1])) best = [at, item, i, j];
          }
        }
      }
    });
    if (best !== null) {
      const [at, item, i, j] = best;
      const [reading, cand] = readings[at];
      const found = hit(item, AFFIX, reading, cand, i, j, 0);
      [found.before, found.after] = cores[at].steps(i, j);
      return found;
    }
    if (typos === 0) return null;
    let typo = null;
    for (let at = 0; at < readings.length; at++) {
      const [reading, cand] = readings[at];
      if (reading === CAPITALS || reading === SHOUTED) continue;
      const n = cand.key.length;
      // Shortest cores first: the most words taken off.
      const parts = cores[at].pairs().sort((a, b) => a[1] - a[0] - (b[1] - b[0])).slice(0, TYPO_MAX_CORES);
      for (const [i, j] of [[0, n], ...parts]) {
        const found = this.near(reading, cand.key.slice(i, j), typos);
        if (found === null) continue;
        const [item, d] = found;
        // Fewest edits, then the fewest words taken off.
        const rank = [d, n - (j - i), item];
        const old = typo === null ? null : [typo[4], n - (typo[3] - typo[2]), typo[1]];
        if (old === null || less(rank, old)) typo = [at, item, i, j, d];
      }
      if (typo !== null) break;
    }
    if (typo === null) return null;
    const [at, item, i, j, d] = typo;
    const [reading, cand] = readings[at];
    const found = hit(item, TYPO, reading, cand, i, j, d);
    [found.before, found.after] = cores[at].steps(i, j);
    return found;
  }

  /** The entry's key that a hit under `reading` was compared to. */
  keyOf(item, reading) {
    return keyed([...this.item(item).text], reading === VISUAL ? VISUAL : FOLDED, false);
  }
}

const LOWERCASE = /\p{Lowercase}/u;

const less = (a, b) => {
  for (let k = 0; k < a.length; k++) if (a[k] !== b[k]) return a[k] < b[k];
  return false;
};
