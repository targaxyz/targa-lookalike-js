#!/usr/bin/env node
// Rebuild src/data.js from the Unicode Character Database and UTS #39 files,
// and src/psl.js from the Public Suffix List.
//
//   node scripts/build-data.mjs            # latest published Unicode version
//   node scripts/build-data.mjs 18.0.0     # a specific version
//   node scripts/build-data.mjs 18.0.0 --psl path/to/public_suffix_list.dat
//
// Downloads confusables.txt, Scripts.txt, ScriptExtensions.txt,
// PropertyValueAliases.txt, DerivedCoreProperties.txt, CaseFolding.txt and
// UnicodeData.txt from unicode.org and writes one compact module, so the
// package needs no file access at run time and works in browsers.
//
// The suffix list is read from a file, by default the snapshot the Rust crate
// targa-lookalike keeps (../targa-lookalike-rs/data/public_suffix_list.dat),
// so the two ports judge domains by the same list.

import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
const option = (name) => {
  const at = args.indexOf(name);
  if (at < 0) return undefined;
  const [, value] = args.splice(at, 2);
  return value;
};
const pslPath =
  option("--psl") ??
  fileURLToPath(new URL("../../targa-lookalike-rs/data/public_suffix_list.dat", import.meta.url));

const BASE = "https://www.unicode.org/Public";
const version = args[0] ?? "latest";
const sec = version === "latest" ? `${BASE}/security/latest` : `${BASE}/${version}/security`;
const ucd = version === "latest" ? `${BASE}/UCD/latest/ucd` : `${BASE}/${version}/ucd`;

async function get(url) {
  console.log(`fetching ${url}`);
  const res = await fetch(url, { headers: { "User-Agent": "targa-lookalike-update" } });
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  return res.text();
}

function rows(text) {
  const out = [];
  for (const line of text.split("\n")) {
    const body = line.split("#", 1)[0].replace(/^﻿/, "").trim();
    if (body) out.push(body.split(";").map((f) => f.trim()));
  }
  return out;
}

function range(field) {
  const [lo, hi] = field.split("..");
  return [parseInt(lo, 16), parseInt(hi ?? lo, 16)];
}

const hex = (n) => n.toString(16);

/** Sorted [lo, hi, value] ranges, neighbours with the same value merged. */
function merged(items) {
  items.sort((a, b) => a[0] - b[0]);
  const out = [];
  for (const [lo, hi, v] of items) {
    const last = out[out.length - 1];
    if (last && last[1] + 1 === lo && last[2] === v) last[1] = hi;
    else out.push([lo, hi, v]);
  }
  return out;
}

const pack = (items) =>
  merged(items)
    .map(([lo, hi, v]) => (hi === lo ? `${hex(lo)}` : `${hex(lo)}-${hex(hi)}`) + (v === "" ? "" : `:${v}`))
    .join(",");

const [confusablesTxt, scriptsTxt, extTxt, aliasesTxt, coreTxt, foldTxt, dataTxt] = await Promise.all([
  get(`${sec}/confusables.txt`),
  get(`${ucd}/Scripts.txt`),
  get(`${ucd}/ScriptExtensions.txt`),
  get(`${ucd}/PropertyValueAliases.txt`),
  get(`${ucd}/DerivedCoreProperties.txt`),
  get(`${ucd}/CaseFolding.txt`),
  get(`${ucd}/UnicodeData.txt`),
]);

const unicodeVersion = /^# Version: (\S+)/m.exec(confusablesTxt)?.[1] ?? "unknown";

// Script names, indexed. Short alias -> long name for Script_Extensions.
const names = [];
const index = (name) => {
  let i = names.indexOf(name);
  if (i < 0) i = names.push(name) - 1;
  return i;
};
const alias = new Map();
for (const line of aliasesTxt.split("\n")) {
  const m = /^sc\s*;\s*(\w+)\s*;\s*(\w+)/.exec(line);
  if (m) alias.set(m[1], m[2]);
}

const scripts = pack(rows(scriptsTxt).map((r) => [...range(r[0]), index(r[1])]));
const extensions = pack(
  rows(extTxt).map((r) => [
    ...range(r[0]),
    r[1]
      .split(/\s+/)
      .map((s) => index(alias.get(s) ?? s))
      .join("."),
  ]),
);
const ignorable = pack(
  rows(coreTxt)
    .filter((r) => r[1] === "Default_Ignorable_Code_Point")
    .map((r) => [...range(r[0]), ""]),
);
const confusables = rows(confusablesTxt)
  .map((r) => `${hex(parseInt(r[0], 16))}:${r[1].split(/\s+/).map((c) => hex(parseInt(c, 16))).join(".")}`)
  .join(",");
// Full case folding: statuses C (common) and F (full).
const folds = rows(foldTxt)
  .filter((r) => r[1] === "C" || r[1] === "F")
  .map((r) => `${hex(parseInt(r[0], 16))}:${r[2].split(/\s+/).map((c) => hex(parseInt(c, 16))).join(".")}`)
  .join(",");

// UnicodeData.txt: combining marks, letters and numbers, combining classes.
// "<..., First>" and "<..., Last>" rows mark a range.
const unicodeData = [];
{
  let first = null;
  for (const line of dataTxt.split("\n")) {
    if (!line.trim()) continue;
    const f = line.split(";");
    const cp = parseInt(f[0], 16);
    if (f[1].endsWith(", First>")) first = cp;
    else if (f[1].endsWith(", Last>")) {
      unicodeData.push([first, cp, f]);
      first = null;
    } else unicodeData.push([cp, cp, f]);
  }
}
// General_Category Mn, Mc, Me.
const marks = pack(unicodeData.filter(([, , f]) => f[2][0] === "M").map(([lo, hi]) => [lo, hi, ""]));
// Letters and numbers: General_Category L* or N*, or any numeric value.
const alnum = pack(
  unicodeData.filter(([, , f]) => "LN".includes(f[2][0]) || f[6] || f[7] || f[8]).map(([lo, hi]) => [lo, hi, ""]),
);
// Canonical_Combining_Class other than 0.
const combining = pack(
  unicodeData.filter(([, , f]) => Number(f[3]) !== 0).map(([lo, hi, f]) => [lo, hi, Number(f[3]).toString(16)]),
);

const out = `// Generated by scripts/build-data.mjs from the Unicode Character Database and
// UTS #39 data files, Unicode ${unicodeVersion}. Do not edit by hand.
// © Unicode, Inc., used under the Unicode License v3 (see LICENSE-UNICODE).
// Format: comma-separated entries, code points in hex.

export const UNICODE_VERSION = ${JSON.stringify(unicodeVersion)};

/** Script names; the tables below refer to them by position. */
export const SCRIPT_NAMES = ${JSON.stringify(names)};

/** Script property: "lo-hi:script". */
export const SCRIPTS = ${JSON.stringify(scripts)};

/** Script_Extensions property: "lo-hi:script.script". */
export const SCRIPT_EXTENSIONS = ${JSON.stringify(extensions)};

/** Default_Ignorable_Code_Point: "lo-hi". */
export const DEFAULT_IGNORABLE = ${JSON.stringify(ignorable)};

/** UTS #39 confusables: "source:prototype.prototype". */
export const CONFUSABLES = ${JSON.stringify(confusables)};

/** Full case folding (CaseFolding.txt, statuses C and F): "source:folded.folded". */
export const CASE_FOLDING = ${JSON.stringify(folds)};

/** Combining marks (General_Category Mn, Mc, Me): "lo-hi". */
export const MARKS = ${JSON.stringify(marks)};

/** Letters and numbers (General_Category L*, N*, or a numeric value): "lo-hi". */
export const ALNUM = ${JSON.stringify(alnum)};

/** Canonical_Combining_Class other than 0: "lo-hi:class" (class in hex). */
export const COMBINING_CLASS = ${JSON.stringify(combining)};
`;
const target = fileURLToPath(new URL("../src/data.js", import.meta.url));
writeFileSync(target, out);
console.log(`wrote ${target} (Unicode ${unicodeVersion}, ${out.length} bytes)`);

// --- the Public Suffix List ----------------------------------------------------

// Rules as the Rust crate reads them: a rule ends at the first white space,
// "//" starts a comment. Flags: 1 = a suffix, 2 = every name one label below
// is a suffix (a "*." rule), 4 = an exception to a "*." rule (a "!" rule),
// 8 = from the private section.
const pslText = readFileSync(pslPath, "utf8");
const pslVersion = /^\/\/ VERSION:\s*(\S+)/m.exec(pslText)?.[1] ?? "unknown";
const rules = new Map();
let privateSection = false;
let deepest = 1;
for (const line of pslText.split("\n")) {
  if (line.includes("===BEGIN PRIVATE DOMAINS===")) privateSection = true;
  const rule = line.trim().split(/\s+/)[0] ?? "";
  if (!rule || rule.startsWith("//")) continue;
  let name = rule;
  let flag = 1;
  if (rule.startsWith("!")) [name, flag] = [rule.slice(1), 4];
  else if (rule.startsWith("*.")) [name, flag] = [rule.slice(2), 2];
  if (!name || name.includes("*")) throw new Error(`unsupported suffix rule ${rule}`);
  name = name.toLowerCase();
  deepest = Math.max(deepest, name.split(".").length + (flag === 2 ? 1 : 0));
  rules.set(name, (rules.get(name) ?? 0) | flag | (privateSection ? 8 : 0));
}
if (rules.size < 5000) throw new Error("the suffix list looks truncated");

// A trie of labels, last label first: "label[flag](child,child,...)". The
// flag is one character of FLAG_MARKS, left out for a leaf with flag 1 and
// for an inner name with flag 0.
const FLAG_MARKS = ".!#$%&'*+;<=>?^~";
const root = new Map();
for (const [name, flag] of rules) {
  let kids = root;
  let node;
  for (const label of name.split(".").reverse()) {
    if (/[(),]/.test(label) || [...label].some((c) => FLAG_MARKS.includes(c))) {
      throw new Error(`label ${label} holds a character the packed form uses`);
    }
    if (!kids.has(label)) kids.set(label, { flag: 0, kids: new Map() });
    node = kids.get(label);
    kids = node.kids;
  }
  node.flag = flag;
}
const serialize = (kids) =>
  [...kids.keys()]
    .sort()
    .map((label) => {
      const node = kids.get(label);
      const leaf = node.kids.size === 0;
      const mark = node.flag === (leaf ? 1 : 0) ? "" : FLAG_MARKS[node.flag];
      return label + mark + (leaf ? "" : `(${serialize(node.kids)})`);
    })
    .join(",");
const trie = serialize(root);
const psl = `// Generated by scripts/build-data.mjs from the Public Suffix List
// (https://publicsuffix.org/), VERSION ${pslVersion}. Do not edit by hand.
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// The rules of the list, repacked as a trie of labels, last label first:
// "label[flag](child,child,...)". Flags, one character of FLAG_MARKS:
// 1 = a suffix, 2 = every name one label below is a suffix ("*." rule),
// 4 = an exception to such a rule ("!" rule), 8 = from the private section.
// A leaf without a mark has flag 1; an inner name without one, flag 0.

/** The VERSION line of the list: a UTC date and time. */
export const PUBLIC_SUFFIX_LIST_VERSION = ${JSON.stringify(pslVersion)};

/** No rule has more labels than this (a "*." rule counts one more). */
export const PSL_MAX_LABELS = ${deepest};

export const FLAG_MARKS = ${JSON.stringify(FLAG_MARKS)};

export const PSL_TRIE = ${JSON.stringify(trie)};
`;
const pslTarget = fileURLToPath(new URL("../src/psl.js", import.meta.url));
writeFileSync(pslTarget, psl);
console.log(`wrote ${pslTarget} (Public Suffix List ${pslVersion}, ${rules.size} rules, ${psl.length} bytes)`);
