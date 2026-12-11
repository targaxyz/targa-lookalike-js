// Unicode tables and string helpers shared by the UTS #39 functions and the
// protected list. Internal: not exported from the package.

import * as data from "./data.js";

export const lazy = (make) => {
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

export const confusables = lazy(() => charMap(data.CONFUSABLES));
const caseFolding = lazy(() => charMap(data.CASE_FOLDING));
const ignorable = lazy(() => rangeMap(data.DEFAULT_IGNORABLE, () => true));
const scriptTable = lazy(() => rangeMap(data.SCRIPTS, (v) => data.SCRIPT_NAMES[Number(v)]));
const extensionTable = lazy(() =>
  rangeMap(data.SCRIPT_EXTENSIONS, (v) => v.split(".").map((i) => data.SCRIPT_NAMES[Number(i)])),
);
const markTable = lazy(() => rangeMap(data.MARKS, () => true));
const alnumTable = lazy(() => rangeMap(data.ALNUM, () => true));
const classTable = lazy(() => rangeMap(data.COMBINING_CLASS, (v) => parseInt(v, 16)));

export const isDefaultIgnorable = (ch) => ignorable()(ch.codePointAt(0)) === true;

/** Script property by long name, "Unknown" when unassigned. */
export const scriptOf = (ch) => scriptTable()(ch.codePointAt(0)) ?? "Unknown";

/** Script_Extensions as long names; falls back to the Script property. */
export const scriptExtensions = (ch) => extensionTable()(ch.codePointAt(0)) ?? [scriptOf(ch)];

/** A combining mark: General_Category Mn, Mc or Me. */
export const isMark = (ch) => markTable()(ch.codePointAt(0)) === true;

/** A letter or a number, as Python's str.isalnum sees it. */
export const isAlnum = (ch) => alnumTable()(ch.codePointAt(0)) === true;

/** Canonical_Combining_Class; 0 for starters. */
export const combiningClass = (ch) => classTable()(ch.codePointAt(0)) ?? 0;

/** The confusable prototype of a character, or undefined. */
export const prototype = (ch) => confusables().get(ch);

// Characters in these scripts are shared by many writing systems and never
// decide which script a string is written in.
export const NEUTRAL = new Set(["Common", "Inherited"]);
export const decides = (script) => !NEUTRAL.has(script) && script !== "Unknown";

/** The script deciding a character, or null for Common, Inherited and unassigned. */
export const scriptName = (ch) => {
  const sc = scriptOf(ch);
  return decides(sc) ? sc : null;
};

/** Full Unicode case folding, so "PAVEL", "pavel" and "Straße"/"STRASSE" fall together. */
const ASCII = /^[\x00-\x7f]*$/;

export const casefold = (s) => {
  if (ASCII.test(s)) return s.toLowerCase();
  const table = caseFolding();
  let out = "";
  for (const ch of s) out += table.get(ch) ?? ch;
  return out;
};

/** What Python's str.strip() removes. */
const isSpace = (code) =>
  (code >= 0x09 && code <= 0x0d) ||
  (code >= 0x1c && code <= 0x20) ||
  code === 0x85 ||
  code === 0xa0 ||
  code === 0x1680 ||
  (code >= 0x2000 && code <= 0x200a) ||
  code === 0x2028 ||
  code === 0x2029 ||
  code === 0x202f ||
  code === 0x205f ||
  code === 0x3000;

/** `s` without leading and trailing white space, as Python's str.strip(). Linear time. */
export const strip = (s) => {
  let a = 0;
  let b = s.length;
  while (a < b && isSpace(s.charCodeAt(a))) a++;
  while (b > a && isSpace(s.charCodeAt(b - 1))) b--;
  return a === 0 && b === s.length ? s : s.slice(a, b);
};

/** `s` without trailing dots. Linear time. */
export const trimDots = (s) => {
  let b = s.length;
  while (b > 0 && s.charCodeAt(b - 1) === 0x2e) b--;
  return s.slice(0, b);
};

// A lone surrogate, which no Unicode text holds.
const LONE = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g;

/** `s` with lone surrogates replaced by U+FFFD, as any conversion to UTF-8 does. */
export const wellFormed = (s) => String(s).replace(LONE, "\ufffd");
