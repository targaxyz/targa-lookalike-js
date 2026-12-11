// Host names: taking one out of a URL, decoding it, and splitting it at the
// public suffix with the bundled Public Suffix List. Internal.

import { FLAG_MARKS, PSL_MAX_LABELS, PSL_TRIE } from "./psl.js";
import { casefold, lazy, strip } from "./unicode.js";

/** Longest input looked at when searching for the host of a URL, in characters. */
const MAX_INPUT_CHARS = 4096;

/** Longest host accepted, in characters. DNS allows 253. */
const MAX_HOST_CHARS = 255;

const MAX_CODE_POINT = 0x10ffff;

// --- punycode (RFC 3492) -------------------------------------------------------

/**
 * Decodes the body of an `xn--` label into code points, or null on malformed
 * input. Matches Python's punycode codec in strict mode. Callers pass labels
 * of at most 255 characters.
 */
export function punycodeDecode(label) {
  for (let i = 0; i < label.length; i++) if (label.charCodeAt(i) >= 0x80) return null;
  const cut = label.lastIndexOf("-");
  const basic = cut < 0 ? "" : label.slice(0, cut);
  const extended = cut < 0 ? label : label.slice(cut + 1);
  const out = [];
  for (let i = 0; i < basic.length; i++) out.push(basic.charCodeAt(i));
  let code = 0x80;
  let pos = 0;
  let bias = 72;
  let at = 0;
  while (at < extended.length) {
    const first = at === 0;
    const size = out.length + 1;
    // Past this, the code point is past U+10FFFF whatever follows.
    const ceiling = (MAX_CODE_POINT + 1) * size;
    let delta = 0;
    let weight = 1;
    for (let k = 36; ; k += 36) {
      if (at >= extended.length) return null;
      const c = extended.charCodeAt(at++);
      const digit = c >= 65 && c <= 90 ? c - 65 : c >= 97 && c <= 122 ? c - 97 : c >= 48 && c <= 57 ? c - 22 : -1;
      if (digit < 0) return null;
      const t = Math.min(Math.max(k - bias, 1), 26);
      if (digit > 0) {
        if (weight > ceiling) return null;
        delta += digit * weight;
        if (delta > ceiling) return null;
      }
      if (digit < t) break;
      weight *= 36 - t;
    }
    pos += delta;
    code += Math.floor(pos / size);
    if (code > MAX_CODE_POINT) return null;
    pos %= size;
    out.splice(pos, 0, code);
    pos += 1;
    let d = first ? Math.floor(delta / 700) : Math.floor(delta / 2);
    d += Math.floor(d / size);
    let divisions = 0;
    while (d > 455) {
      d = Math.floor(d / 35);
      divisions += 36;
    }
    bias = divisions + Math.floor((36 * d) / (d + 38));
  }
  return out;
}

const digitChar = (d) => String.fromCharCode(d < 26 ? 97 + d : 22 + d);

/** Encodes a label as the body of an `xn--` label, or null on overflow. */
export function punycodeEncode(label) {
  const input = [];
  for (const ch of label) input.push(ch.codePointAt(0));
  let out = "";
  for (const c of input) if (c < 0x80) out += String.fromCharCode(c);
  const basic = out.length;
  let handled = basic;
  if (basic > 0) out += "-";
  const U32 = 0xffffffff;
  let code = 0x80;
  let delta = 0;
  let bias = 72;
  while (handled < input.length) {
    let next = Infinity;
    for (const c of input) if (c >= code && c < next) next = c;
    if (next === Infinity) return null;
    delta += (next - code) * (handled + 1);
    if (delta > U32) return null;
    code = next;
    for (const c of input) {
      if (c < code && ++delta > U32) return null;
      if (c === code) {
        let q = delta;
        for (let k = 36; ; k += 36) {
          const t = k <= bias ? 1 : Math.min(k - bias, 26);
          if (q < t) break;
          out += digitChar(t + ((q - t) % (36 - t)));
          q = Math.floor((q - t) / (36 - t));
        }
        out += digitChar(q);
        let d = handled === basic ? Math.floor(delta / 700) : Math.floor(delta / 2);
        d += Math.floor(d / (handled + 1));
        let divisions = 0;
        while (d > 455) {
          d = Math.floor(d / 35);
          divisions += 36;
        }
        bias = divisions + Math.floor((36 * d) / (d + 38));
        delta = 0;
        handled += 1;
      }
    }
    delta += 1;
    code += 1;
    if (delta > U32 || code > U32) return null;
  }
  return out;
}

// --- the Public Suffix List ------------------------------------------------------

/** Rule name (lower-case, NFD) -> flags: 1 suffix, 2 "*." rule, 4 "!" rule, 8 private. */
const suffixes = lazy(() => {
  const map = new Map();
  const trie = PSL_TRIE;
  let at = 0;
  // Reads the nodes of one level, below the labels in `tail` (last label first).
  const level = (tail) => {
    for (;;) {
      let end = at;
      while (end < trie.length && !"(),".includes(trie[end])) end++;
      let label = trie.slice(at, end);
      let flag = -1;
      const mark = FLAG_MARKS.indexOf(label[label.length - 1]);
      if (mark > 0) {
        flag = mark;
        label = label.slice(0, -1);
      }
      const name = tail === "" ? label : `${label}.${tail}`;
      at = end;
      if (trie[at] === "(") {
        at++;
        if (flag < 0) flag = 0;
        level(name);
        at++; // ")"
      } else if (flag < 0) {
        flag = 1;
      }
      if (flag) map.set(name.normalize("NFD"), flag);
      if (trie[at] !== ",") return;
      at++;
    }
  };
  level("");
  return map;
});

const suffixFlags = (name) => suffixes().get(name) ?? 0;

// --- hosts -----------------------------------------------------------------------

/** The key a domain is compared by: lower-case, Normalization Form D. */
export const canonical = (domain) => domain.normalize("NFD");

const isAscii = (s) => {
  for (let i = 0; i < s.length; i++) if (s.charCodeAt(i) >= 0x80) return false;
  return true;
};

/** A host name split into labels. */
export class Host {
  constructor(labels, written, idn, registrable, privateSuffix) {
    /** Labels as a person reads them: lower-case, punycode decoded. */
    this.labels = labels;
    /** The same labels with the capitals they were written with. */
    this.written = written;
    /** A label holds non-ASCII characters. */
    this.idn = idn;
    /** Index of the label that starts the registrable domain, or null. */
    this.registrable = registrable;
    /** The public suffix comes from the private section of the list. */
    this.privateSuffix = privateSuffix;
  }

  join(start) {
    return this.labels.slice(start).join(".");
  }

  registrableDomain() {
    return this.registrable === null ? null : this.join(this.registrable);
  }

  suffix() {
    return this.registrable === null ? this.join(0) : this.join(this.registrable + 1);
  }

  /** The host in ASCII, non-ASCII labels as punycode; null when one cannot be encoded. */
  ascii() {
    const out = [];
    for (const label of this.labels) {
      if (isAscii(label)) out.push(label);
      else {
        const encoded = punycodeEncode(label);
        if (encoded === null) return null;
        out.push(`xn--${encoded}`);
      }
    }
    return out.join(".");
  }
}

/** The first `n` code points of `s`. */
function takeChars(s, n) {
  let count = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
      const d = s.charCodeAt(i + 1);
      if (d >= 0xdc00 && d <= 0xdfff) i++;
    }
    if (++count === n) return s.slice(0, i + 1);
  }
  return s;
}

const countChars = (s, limit) => {
  let count = 0;
  for (const _ of s) if (++count > limit) break;
  return count;
};

const isAsciiAlpha = (c) => (c >= 65 && c <= 90) || (c >= 97 && c <= 122);
const isAsciiDigit = (c) => c >= 48 && c <= 57;

/** The authority of a URL: what follows the scheme, up to the path. */
function authority(text) {
  let rest = text;
  const at = rest.indexOf("://");
  if (at >= 0) {
    const scheme = rest.slice(0, at);
    let valid = scheme.length > 0 && isAsciiAlpha(scheme.charCodeAt(0));
    for (let i = 1; valid && i < scheme.length; i++) {
      const c = scheme.charCodeAt(i);
      valid = isAsciiAlpha(c) || isAsciiDigit(c) || c === 43 || c === 45 || c === 46;
    }
    if (valid) rest = rest.slice(at + 3);
  } else if (rest.startsWith("//")) {
    rest = rest.slice(2);
  }
  const end = rest.search(/[/?#\\]/);
  return end < 0 ? rest : rest.slice(0, end);
}

const DOTS = /[\u3002\uff0e\uff61]/g;

/** The host part of a URL or of a bare host name, before any decoding; null if none. */
function hostPart(input) {
  const text = takeChars(strip(input), MAX_INPUT_CHARS);
  let rest = authority(text);
  const user = rest.lastIndexOf("@");
  if (user >= 0) rest = rest.slice(user + 1);
  if (rest.startsWith("[")) return null; // an IPv6 address
  const colon = rest.lastIndexOf(":");
  if (colon >= 0 && /^[0-9]*$/.test(rest.slice(colon + 1))) rest = rest.slice(0, colon); // a port
  let host = rest.replace(DOTS, ".");
  let b = host.length;
  while (b > 0 && host.charCodeAt(b - 1) === 0x2e) b--;
  host = host.slice(0, b);
  if (!host || countChars(host, MAX_HOST_CHARS) > MAX_HOST_CHARS) return null;
  return host;
}

// White space, control characters and the characters that delimit the parts
// of a URL: none can be part of a host name.
const NOT_IN_A_HOST = /[\p{White_Space}\p{Cc}:/\\?#@[\]%]/u;

/**
 * Parses a host name or a URL. null when there is no host name in it: an
 * empty or over-long host, an IP address, an empty label, a label that is
 * not valid punycode, or a character no host name can hold.
 */
export function parseHost(input) {
  const host = hostPart(input);
  if (host === null) return null;
  const labels = [];
  const written = [];
  let idn = false;
  for (const raw of host.split(".")) {
    if (!raw || NOT_IN_A_HOST.test(raw)) return null;
    let asWritten = raw;
    if (raw.length >= 4 && /^[xX][nN]--/.test(raw)) {
      const decoded = punycodeDecode(raw.slice(4));
      if (decoded === null || decoded.some((c) => c >= 0xd800 && c <= 0xdfff)) return null;
      asWritten = String.fromCodePoint(...decoded);
    }
    const label = casefold(asWritten);
    if (!label || label.includes(".") || NOT_IN_A_HOST.test(label)) return null;
    idn ||= !isAscii(label);
    labels.push(label);
    written.push(asWritten);
  }
  const last = labels[labels.length - 1];
  if (/^[0-9]+$/.test(last)) return null; // an IPv4 address
  const [suffixAt, privateSuffix] = suffixStart(labels);
  return new Host(labels, written, idn, suffixAt > 0 ? suffixAt - 1 : null, privateSuffix);
}

/**
 * Index of the first label of the public suffix, and whether the rule that
 * decided it is from the private section. The longest matching rule wins, an
 * exception rule beats a wildcard rule, and a name no rule matches has its
 * last label as the suffix.
 */
function suffixStart(labels) {
  const n = labels.length;
  const parts = canonical(labels.join(".")).split(".");
  if (parts.length !== n) return [n - 1, false];
  const tail = (i) => parts.slice(i).join(".");
  for (let i = Math.max(n - PSL_MAX_LABELS, 0); i < n; i++) {
    const flags = suffixFlags(tail(i));
    if (flags & 4) return [Math.min(i + 1, n - 1), (flags & 8) !== 0];
    if (i + 1 < n) {
      const parent = suffixFlags(tail(i + 1));
      if (parent & 2) return [i, (parent & 8) !== 0];
    }
    if (flags & 1) return [i, (flags & 8) !== 0];
  }
  return [n - 1, false];
}

/** True when the suffix of the host is named by a rule, not just the fallback. */
export function knownSuffix(host) {
  const suffix = canonical(host.suffix());
  if (suffixFlags(suffix) & 1) return true;
  const dot = suffix.indexOf(".");
  return dot >= 0 && (suffixFlags(suffix.slice(dot + 1)) & 2) !== 0;
}

/**
 * The user information of a URL, when it reads as a host name itself:
 * "https://paypal.com@evil.example" shows the reader one domain and goes to another.
 */
export function userinfoHost(input) {
  const text = takeChars(strip(input), MAX_INPUT_CHARS);
  const auth = authority(text);
  const at = auth.lastIndexOf("@");
  if (at < 0) return null;
  // A scheme-less "name@host" is an e-mail address, not a disguised URL.
  if (!text.includes("//")) return null;
  return parseHost(auth.slice(0, at).split(/[:@]/)[0]);
}
