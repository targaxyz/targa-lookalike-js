// What exactly a candidate changed to copy a protected entry: the facts
// behind the reasons of a finding. Internal.

import { DIGIT, isLetter, TYPO } from "./engine.js";
import { mixedScript, scripts } from "./index.js";
import { casefold, combiningClass, isDefaultIgnorable, isMark as isMarkChar, scriptName } from "./unicode.js";

// How one stretch of the candidate differs from the entry.
export const CONFUSABLE = "confusable";
export const ASCII_ONE = "ascii_one";
export const ASCII_PAIR = "ascii_pair"; // with `min`: the letters needed for confidence
export const DIGIT_SWAP = "digit";
export const ACCENT = "accent";
export const VARIANT = "variant";

/** Scripts whose letters join, where zero-width joiners are ordinary spelling. */
const JOINING = new Set([
  "Arabic", "Syriac", "Nko", "Mongolian", "Devanagari", "Bengali", "Gurmukhi",
  "Gujarati", "Oriya", "Tamil", "Telugu", "Kannada", "Malayalam", "Sinhala",
  "Khmer", "Myanmar", "Tibetan", "Thai", "Lao",
]);

const isAscii = (s) => {
  for (let i = 0; i < s.length; i++) if (s.charCodeAt(i) >= 0x80) return false;
  return true;
};

const isVariationSelector = (ch) => {
  const c = ch.codePointAt(0);
  return (c >= 0xfe00 && c <= 0xfe0f) || (c >= 0xe0100 && c <= 0xe01ef) || (c >= 0x180b && c <= 0x180d) || c === 0x180f;
};

/** An accent, a tone mark or another mark that is not part of the key. */
export const isMark = (ch) => ch.codePointAt(0) >= 0x80 && !isLetter(ch) && (combiningClass(ch) !== 0 || isMarkChar(ch));

const WHITE = /\p{White_Space}/u;
const isWhitespace = (ch) => WHITE.test(ch);

// What a character that is neither a letter nor a mark is.
const INVISIBLE = 0; // hidden on purpose: a zero-width space between letters
const SEPARATOR = 1; // a visible separator, or a joiner where joiners are spelling
const NOTHING = 2; // decoration that says nothing: a variation selector after an emoji

function other(chars, at) {
  const ch = chars[at];
  if (!isDefaultIgnorable(ch)) return SEPARATOR;
  if (isVariationSelector(ch)) return NOTHING;
  if (ch === "\u200c" || ch === "\u200d") {
    // Between emoji, or after a letter of a joining script: ordinary.
    let before;
    for (let k = at - 1; k >= 0; k--) {
      if (!isMark(chars[k])) {
        before = chars[k];
        break;
      }
    }
    let joins = false;
    if (before !== undefined) {
      if (isLetter(before)) {
        const script = scriptName(before);
        joins = script !== null && JOINING.has(script);
      } else joins = true;
    }
    if (joins) return NOTHING;
  }
  return INVISIBLE;
}

const base = (s) => {
  let out = "";
  for (const c of s.normalize("NFD")) if (!isMark(c)) out += c;
  return casefold(out);
};

/** Letters that keyboards and spelling habits of one language exchange. */
const VARIANTS = ["iı", "يیىې", "كکڪ", "هھہەة"];

const single = (s) => {
  const chars = [...s];
  return chars.length === 1 ? chars[0] : null;
};

function variant(cand, prot) {
  const c = single(cand);
  const p = single(prot);
  return c !== null && p !== null && VARIANTS.some((set) => set.includes(c) && set.includes(p));
}

/** The class of a swap: { class, min? } or null when the two are the same letter. */
export function classify(cand, prot) {
  if (casefold(cand) === casefold(prot)) return null;
  if (base(cand) === base(prot)) return { class: ACCENT };
  if (variant(cand, prot)) return { class: VARIANT };
  if (!(isAscii(cand) && isAscii(prot))) return { class: CONFUSABLE };
  const digit = (s) => /[0-9]/.test(s);
  if (digit(cand) !== digit(prot)) return { class: DIGIT_SWAP };
  if (cand.length === 1 && prot.length === 1) return { class: ASCII_ONE };
  // "cl" for "d" is the weakest pair: a gap shows between the letters.
  const d = (s) => {
    const l = s.toLowerCase();
    return l === "d" || l === "cl";
  };
  return { class: ASCII_PAIR, min: d(cand) || d(prot) ? 8 : 7 };
}

/** Letters and their marks of chars[from..=to], with the accents that follow the last letter. */
function letters(chars, from, to) {
  let out = "";
  for (let at = from; at < chars.length; at++) {
    const ch = chars[at];
    const accent = isMark(ch) && !isDefaultIgnorable(ch);
    if (at > to && !accent) break;
    if (isLetter(ch) || accent) out += ch;
  }
  return out;
}

function runEnd(keyed, at, limit) {
  let end = at + 1;
  while (end < limit && keyed.src[end] === keyed.src[at]) end++;
  return end;
}

/** Visible separators between the first and last letter of a key range: [position, char]. */
function separators(chars, keyed, start, end) {
  const out = [];
  let k = start;
  const first = keyed.src[start];
  const last = keyed.last[end - 1];
  for (let at = first + 1; at < last; at++) {
    let ch = chars[at];
    if (isLetter(ch) || isMark(ch) || other(chars, at) !== SEPARATOR) continue;
    while (k < end && keyed.src[k] < at) k++;
    if (isWhitespace(ch)) ch = " ";
    // A run of separators counts once.
    if (out.length === 0 || out[out.length - 1][0] !== k - start) out.push([k - start, ch]);
  }
  return out;
}

/** Visible, non-space characters outside the first and last letter. */
function edges(chars, first, last) {
  const out = [];
  for (let at = 0; at < chars.length; at++) {
    if (at >= first && at <= last) continue;
    const ch = chars[at];
    const visible = !isLetter(ch) && !isMark(ch) && !isWhitespace(ch) && other(chars, at) === SEPARATOR;
    if (visible && !out.includes(ch)) out.push(ch);
  }
  return out;
}

const sameTail = (x, xf, y, yf) => {
  if (x.length - xf !== y.length - yf) return false;
  for (let k = 0; xf + k < x.length; k++) if (x[xf + k] !== y[yf + k]) return false;
  return true;
};

/** The one edit between keys x (candidate) and y (entry): { kind, ... }. */
export function edit(x, y) {
  let p = 0;
  while (p < x.length && p < y.length && x[p] === y[p]) p++;
  const doubled = (s, q) => (q > 0 && s[q - 1] === s[q]) || (q + 1 < s.length && s[q + 1] === s[q]);
  if (x.length === y.length && p < x.length) {
    if (p + 1 < x.length && x[p] === y[p + 1] && x[p + 1] === y[p] && sameTail(x, p + 2, y, p + 2)) {
      return { kind: "swapped", a: p, b: p + 1 };
    }
    if (sameTail(x, p + 1, y, p + 1)) return { kind: "replaced", from: p, with: p };
  } else if (x.length === y.length + 1 && sameTail(x, p + 1, y, p)) {
    return doubled(x, p) ? { kind: "doubled", at: p } : { kind: "added", at: p };
  } else if (x.length + 1 === y.length && sameTail(x, p, y, p + 1)) {
    return doubled(y, p) ? { kind: "undoubled", at: p } : { kind: "dropped", at: p };
  }
  return { kind: "two" };
}

const firstLower = (c) => {
  const l = c.toLowerCase();
  return String.fromCodePoint(l.codePointAt(0));
};

/**
 * Works out what the candidate `chars` changed to match the hit's entry.
 * Returns { swaps, invisible, seps, edge, words, glued, digits, edit, scripts }.
 */
export function explain(index, hit, chars, affixes) {
  const facts = {
    swaps: [],
    invisible: [],
    seps: null,
    edge: [],
    words: [],
    glued: false,
    digits: "",
    edit: null,
    scripts: [],
  };
  const item = index.item(hit.item);
  const text = [...item.text];
  const prot = index.keyOf(hit.item, hit.reading);
  const cand = hit.cand;
  if (hit.start >= hit.end || hit.end > cand.key.length || prot.key.length === 0) return facts;
  const first = cand.src[hit.start];
  const last = cand.last[hit.end - 1];
  const m = prot.key.length;

  if (hit.kind === TYPO) {
    // Name the letters as they were written, not as the key holds them.
    const ours = (k) => {
      const at = cand.src[hit.start + k] ?? 0;
      return firstLower(chars[at] ?? " ");
    };
    const theirs = (k) => {
      const at = prot.src[k] ?? 0;
      return firstLower(text[at] ?? " ");
    };
    const found = hit.distance === 1 ? edit(cand.key.slice(hit.start, hit.end), prot.key) : { kind: "two" };
    switch (found.kind) {
      case "swapped":
        facts.edit = { kind: "swapped", a: theirs(found.a), b: theirs(found.b) };
        break;
      case "doubled":
      case "added":
        facts.edit = { kind: found.kind, c: ours(found.at) };
        break;
      case "undoubled":
      case "dropped":
        facts.edit = { kind: found.kind, c: theirs(found.at) };
        break;
      case "replaced":
        facts.edit = { kind: "replaced", from: theirs(found.from), with: ours(found.with) };
        break;
      default:
        facts.edit = { kind: "two" };
    }
  } else {
    // Walk both keys in step, one stretch of equal length at a time.
    let i = hit.start;
    let j = 0;
    while (i < hit.end && j < m) {
      let ie = runEnd(cand, i, hit.end);
      let je = runEnd(prot, j, m);
      while (ie - i !== je - j) {
        if (ie - i < je - j && ie < hit.end) ie = runEnd(cand, ie, hit.end);
        else if (ie - i > je - j && je < m) je = runEnd(prot, je, m);
        else break;
      }
      const c = letters(chars, cand.src[i], cand.last[ie - 1]);
      const p = letters(text, prot.src[j], prot.last[je - 1]);
      const cls = classify(c, p);
      if (cls !== null) {
        const swap = { cand: c, prot: p, ...cls };
        const known = facts.swaps.some(
          (s) => s.cand === swap.cand && s.prot === swap.prot && s.class === swap.class && s.min === swap.min,
        );
        if (!known) facts.swaps.push(swap);
      }
      i = ie;
      j = je;
    }
    const ours = separators(chars, cand, hit.start, hit.end);
    const theirs = separators(text, prot, 0, m);
    const same = ours.length === theirs.length && ours.every((s, k) => s[0] === theirs[k][0] && s[1] === theirs[k][1]);
    if (!same) {
      if (theirs.length === 0) {
        const added = [];
        for (const [, ch] of ours) if (!added.includes(ch)) added.push(ch);
        facts.seps = { kind: "added", chars: added, count: ours.length };
      } else if (ours.length === 0) {
        facts.seps = { kind: "removed" };
      } else {
        facts.seps = { kind: "changed", more: Math.max(ours.length - theirs.length, 0) };
      }
    }
  }

  for (let at = first + 1; at < last; at++) {
    const ch = chars[at];
    if (other(chars, at) === INVISIBLE && !facts.invisible.includes(ch)) facts.invisible.push(ch);
  }

  // Is the word next to the name glued to it?
  const gap = (a, b) => {
    for (let k = a; k < b; k++) if (!isLetter(chars[k]) && !isMark(chars[k])) return true;
    return false;
  };
  const lastBefore = hit.before[hit.before.length - 1];
  if (lastBefore !== undefined && lastBefore[0] !== DIGIT) {
    facts.glued ||= !gap(cand.src[hit.start - 1], first);
  }
  const firstAfter = hit.after[0];
  if (firstAfter !== undefined && firstAfter[0] !== DIGIT) {
    facts.glued ||= !gap(last, cand.src[firstAfter[1]]);
  }
  for (const [step, from] of [...hit.before, ...hit.after]) {
    if (step === DIGIT) {
      const ch = chars[cand.src[from]];
      if (ch !== undefined) facts.digits += ch;
    } else {
      const word = affixes.words[step];
      if (word !== undefined && !facts.words.includes(word)) facts.words.push(word);
    }
  }

  if (hit.before.length === 0 && hit.after.length === 0) {
    const ours = edges(chars, first, last);
    const theirs = edges(text, prot.src[0], prot.last[m - 1]);
    const same = ours.length === theirs.length && ours.every((c, k) => c === theirs[k]);
    if (ours.length && !same) facts.edge = ours;
  }

  const core = chars.slice(first, last + 1).join("");
  const entry = item.text;
  if (mixedScript(core) && !mixedScript(entry)) facts.scripts = [...scripts(core)].sort();
  return facts;
}

/** Any character hidden anywhere in `chars`, for a candidate that differs in nothing else. */
export function hidden(chars) {
  const out = [];
  chars.forEach((ch, at) => {
    if (isDefaultIgnorable(ch) && other(chars, at) === INVISIBLE && !out.includes(ch)) out.push(ch);
  });
  return out;
}

export const hex = (ch) => `U+${ch.codePointAt(0).toString(16).toUpperCase().padStart(4, "0")}`;

/** How a character or a short group is named in a reason: "Cyrillic а (U+0430)", "Latin a", "digit 1", "“rn”". */
export function describe(group) {
  const ch = single(group);
  if (ch === null) return `“${group}”`;
  if (ch >= "0" && ch <= "9" && ch.length === 1) return `digit ${ch}`;
  const script = scriptName(ch);
  if (script !== null && ch.codePointAt(0) < 0x80) return `${script} ${ch}`;
  if (script !== null) return `${script} ${ch} (${hex(ch)})`;
  return `${ch} (${hex(ch)})`;
}
