// A reusable list of protected names, user names and domains: the JavaScript
// port of `Protected` in the Rust crate targa-lookalike 0.3.0, with the same
// answers.

import { finding } from "targa-finding";

import { Affixes, AFFIX, EXACT, IDENTICAL, Index, MAX_CHARS, NO_AFFIXES, prefixDistances, TYPO, isLetter } from "./engine.js";
import { describe, explain, hex, hidden, ACCENT, ASCII_ONE, ASCII_PAIR, CONFUSABLE, DIGIT_SWAP, VARIANT } from "./explain.js";
import { canonical, knownSuffix, parseHost, userinfoHost } from "./host.js";
import { PUBLIC_SUFFIX_LIST_VERSION as PSL_VERSION } from "./psl.js";
import { casefold, scriptName, strip, wellFormed } from "./unicode.js";

const AFFIX_WORDS = [
  "support", "official", "admin", "administrator", "help", "helpdesk", "helper", "team", "real",
  "the", "mod", "moderator", "service", "care", "desk", "staff", "agent", "manager", "ceo", "owner",
  "founder", "customer", "customercare", "assistance", "assist", "verify", "verified", "security",
  "recovery", "claim", "airdrop", "bot", "hr", "jobs", "job", "careers", "career", "recruiting",
  "recruitment", "recruiter", "hiring", "talent", "admins", "mods", "moderation", "services",
  "customerservice", "customersupport", "supportteam", "billing", "payments", "payment", "pay",
  "refund", "refunds", "sales", "office", "hq", "center", "centre", "community", "channel", "news",
  "info", "contact", "trust", "safety", "legal", "compliance", "abuse", "partner", "partners",
  "login", "signin", "logon", "auth", "sso", "account", "accounts", "secure", "verification",
  "confirm", "update", "alert", "alerts", "notice", "portal", "online", "app", "apps", "web",
  "site", "mail", "email", "my", "get", "wallet", "exchange", "bonus", "promo", "giveaway",
  "rewards", "reward", "gift", "gifts", "free", "shop", "store",
];

const FIRST_NAMES = new Set([
  "aaron", "abdul", "abigail", "adam", "adrian", "ahmed", "aisha", "alan", "albert", "alejandro",
  "alex", "alexander", "alexandra", "alexei", "ali", "alice", "alicia", "alina", "amanda", "amelia",
  "amir", "amy", "ana", "anastasia", "andre", "andrea", "andrei", "andrew", "andy", "angel",
  "angela", "anita", "ann", "anna", "anne", "anthony", "anton", "antonio", "aria", "ariana",
  "arthur", "ashley", "austin", "ava", "barbara", "bella", "ben", "benjamin", "betty", "bill",
  "bob", "boris", "brandon", "brenda", "brian", "bruce", "bruno", "carl", "carla", "carlos",
  "carmen", "carol", "caroline", "catherine", "charles", "charlie", "charlotte", "chen", "chloe",
  "chris", "christian", "christina", "christine", "christopher", "claire", "clara", "claudia",
  "daniel", "daniela", "danny", "dave", "david", "deborah", "dennis", "diana", "diego", "dmitri",
  "dmitry", "donald", "donna", "dorothy", "dylan", "edward", "elena", "eli", "elizabeth", "ella",
  "emily", "emma", "eric", "erik", "eva", "evan", "evelyn", "fatima", "felix", "fernando",
  "francesca", "francisco", "frank", "gabriel", "gabriela", "gary", "george", "grace", "greg",
  "gregory", "hannah", "hans", "harry", "hassan", "helen", "henry", "hugo", "ian", "ibrahim",
  "igor", "irina", "isaac", "isabel", "isabella", "ivan", "jack", "jacob", "jake", "james", "jan",
  "jane", "janet", "jason", "javier", "jean", "jeff", "jennifer", "jenny", "jeremy", "jessica",
  "jim", "joan", "joe", "john", "johnny", "jon", "jonathan", "jordan", "jorge", "jose", "joseph",
  "josh", "joshua", "juan", "julia", "julian", "julie", "justin", "karen", "karl", "kate",
  "katherine", "kathy", "katie", "kevin", "kim", "kyle", "lara", "larry", "laura", "lauren", "lea",
  "lee", "lena", "leo", "leon", "liam", "lily", "linda", "lisa", "lucas", "lucia", "lucy", "luis",
  "luke", "luna", "maria", "marie", "mario", "mark", "marta", "martin", "mary", "mateo", "matt",
  "matthew", "max", "maya", "megan", "mei", "melissa", "mia", "michael", "michelle", "miguel",
  "mike", "mila", "mohamed", "mohammad", "mohammed", "monica", "muhammad", "nadia", "nancy",
  "natalia", "natalie", "natasha", "nathan", "nick", "nicole", "nikita", "nikolai", "nina", "noah",
  "nora", "oleg", "olga", "oliver", "olivia", "omar", "oscar", "pablo", "pamela", "patricia",
  "patrick", "paul", "paula", "pavel", "pedro", "peter", "philip", "rachel", "rafael", "raj",
  "ravi", "rebecca", "ricardo", "richard", "rita", "robert", "roberto", "robin", "roman", "ronald",
  "rosa", "rose", "ruth", "ryan", "sam", "samantha", "samuel", "sandra", "sara", "sarah", "scott",
  "sean", "sergei", "sergey", "sergio", "sharon", "simon", "sofia", "sophia", "sophie", "stephanie",
  "stephen", "steve", "steven", "susan", "tanya", "thomas", "tim", "tina", "tom", "tony", "tyler",
  "valentina", "vera", "victor", "victoria", "viktor", "vincent", "vladimir", "wei", "william",
  "yuki", "yusuf", "zoe",
]);

/**
 * Every reason code a finding can carry, strongest evidence first. A finding
 * lists its reasons in this order, so the first reason is the main one.
 */
export const REASON_CODES = Object.freeze([
  "brand_in_userinfo",
  "brand_in_subdomain",
  "confusable_characters",
  "invisible_characters",
  "digit_substitution",
  "ascii_lookalike",
  "typo",
  "combined_domain",
  "added_word",
  "accent_marks",
  "letter_variant",
  "separators",
  "tld_swap",
  "added_digits",
  "identical",
  "mixed_script",
  "punycode",
]);

// Reason codes by position in REASON_CODES.
const [
  BRAND_IN_USERINFO,
  BRAND_IN_SUBDOMAIN,
  CONFUSABLE_CHARACTERS,
  INVISIBLE_CHARACTERS,
  DIGIT_SUBSTITUTION,
  ASCII_LOOKALIKE,
  TYPO_CODE,
  COMBINED_DOMAIN,
  ADDED_WORD,
  ACCENT_MARKS,
  LETTER_VARIANT,
  SEPARATORS,
  TLD_SWAP,
  ADDED_DIGITS,
  IDENTICAL_CODE,
  MIXED_SCRIPT,
  PUNYCODE,
] = REASON_CODES.map((_, i) => i);

/** Snapshot of the bundled Public Suffix List: its VERSION line, a UTC date and time. */
export const PUBLIC_SUFFIX_LIST_VERSION = PSL_VERSION;

const CONFIDENCE = ["low", "medium", "high"];
const LOW = 0;
const MEDIUM = 1;
const HIGH = 2;

// What kind of string is being checked: [label, how a reason names it].
const NAME = ["name", "name"];
const USERNAME = ["username", "user name"];
const DOMAIN = ["domain", "domain name"];

/** Single-precision arithmetic, as the Rust crate computes scores. */
const f32 = Math.fround;

/**
 * What a check found, with a closeness score from 0 to 1: the richer form of
 * a finding. The score is a ranking aid, not a probability.
 */
export class Detail {
  constructor(protectedEntry, label, score, confidence, reasons) {
    /** The protected entry that was copied, exactly as given. */
    this.protected = protectedEntry;
    /** What was checked: "name", "username" or "domain". */
    this.label = label;
    /** How close the candidate is to the entry, 0 to 1. */
    this.score = score;
    /** "low", "medium" or "high". */
    this.confidence = confidence;
    /** Why, strongest evidence first: [{ code, detail }]. */
    this.reasons = reasons;
  }

  /** The code of the main reason: the first one. */
  mainReason() {
    return this.reasons.length ? this.reasons[0].code : "";
  }

  /** The same result as a targa-finding Finding of kind "lookalike". */
  toFinding() {
    return finding("lookalike", this.label, this.protected, {
      confidence: this.confidence,
      reasons: this.reasons,
    });
  }
}

/** Reasons, score and confidence while a result is put together. */
class Verdict {
  constructor() {
    this.reasons = [];
    this.score = 1;
    this.confidence = LOW;
  }

  add(code, factor, detail) {
    this.reasons.push([code, detail]);
    this.score = f32(this.score * f32(factor));
  }

  atLeast(confidence) {
    this.confidence = Math.max(this.confidence, confidence);
  }
}

const quoted = (items) => items.map((i) => `“${i}”`).join(", ");
const codePoints = (chars) => chars.map(hex).join(", ");

/**
 * The name a list entry or a candidate is compared by: trimmed, without a
 * leading "@", cut at the longest length compared. An array of characters.
 */
function prepare(s) {
  const text = withoutAt(strip(s));
  const out = [];
  for (const ch of text) {
    if (out.length === MAX_CHARS) break;
    out.push(ch);
  }
  return out;
}

const withoutAt = (s) => {
  let a = 0;
  while (a < s.length && s.charCodeAt(a) === 0x40) a++;
  return a ? s.slice(a) : s;
};

const longerThan = (s, n) => {
  if (s.length <= n) return false;
  let count = 0;
  for (const _ of s) if (++count > n) return true;
  return false;
};

/**
 * A short name or a common first name: honest people share it. A name of
 * three letters or fewer is short; in Chinese, Japanese and Korean a single
 * character is.
 */
function weak(plain) {
  let weight = 0;
  for (const c of plain) {
    if (!isLetter(c)) continue;
    const script = scriptName(c);
    weight += script === "Han" || script === "Hangul" || script === "Hiragana" || script === "Katakana" ? 2 : 1;
  }
  return weight <= 3 || FIRST_NAMES.has(plain);
}

/** The host of an entry that names a domain, if it does. */
function entryDomain(text) {
  if (!/[.\u3002\uff0e\uff61]/.test(text)) return null;
  const host = parseHost(text);
  return host !== null && host.registrable !== null && knownSuffix(host) ? host : null;
}

const strings = (items, what) => {
  if (typeof items === "string" || items === null || items === undefined || typeof items[Symbol.iterator] !== "function") {
    throw new TypeError(`${what} must be an iterable of strings`);
  }
  return [...items].map(wellFormed);
};

/**
 * A list of names, user names and domains to protect, indexed once so that
 * many candidates can be checked against it quickly.
 *
 * The options and the chainable methods (`maxTypoDistance`, `affixes`,
 * `allow`, `identical`) set the same things; each method returns a new list
 * and leaves the one it is called on unchanged.
 */
export class Protected {
  #entries;
  #names;
  #labels;
  #endings;
  #domains;
  #domainDepth;
  #allowed;
  #allowedDomains;
  #affixes;
  #typos;
  #identical;

  /**
   * @param {Iterable<string>} names Display names, user names (with or
   *   without "@"), brands and domains, in any mix. Empty entries and entries
   *   longer than 128 characters are skipped.
   * @param {{ maxTypoDistance?: number, affixes?: Iterable<string>, allow?: Iterable<string>, identical?: boolean }} [options]
   */
  constructor(names, options = {}) {
    const list = strings(names, "names");
    if (options === null || typeof options !== "object") throw new TypeError("options must be an object");
    this.#entries = [];
    this.#names = new Index();
    this.#labels = new Index();
    this.#endings = new Map();
    this.#domains = new Map();
    this.#domainDepth = 0;
    this.#allowed = new Set();
    this.#allowedDomains = new Set();
    this.#affixes = new Affixes(AFFIX_WORDS);
    this.#typos = 1;
    this.#identical = false;
    for (const original of list) {
      const trimmed = withoutAt(strip(original));
      if (!trimmed || longerThan(trimmed, MAX_CHARS)) continue;
      const entry = this.#entries.length;
      this.#entries.push(original);
      this.#names.add(trimmed, entry, weak);
      const host = entryDomain(trimmed);
      if (host !== null) {
        const at = host.registrable;
        const registrable = host.join(at);
        const label = host.labels[at];
        const ending = host.suffix();
        this.#domainDepth = Math.max(this.#domainDepth, registrable.split(".").length);
        const key = canonical(registrable);
        if (!this.#domains.has(key)) this.#domains.set(key, entry);
        this.#labels.add(label, entry, weak);
        const item = this.#labels.identical(casefold(label));
        if (item !== undefined) {
          const endings = this.#endings.get(item);
          if (endings === undefined) this.#endings.set(item, [ending]);
          else if (!endings.includes(ending)) endings.push(ending);
        }
      } else {
        this.#labels.add(trimmed, entry, weak);
      }
    }
    if (options.maxTypoDistance !== undefined) this.#typos = edits(options.maxTypoDistance);
    if (options.affixes !== undefined) this.#affixes = new Affixes(strings(options.affixes, "affixes"));
    if (options.allow !== undefined) this.#addAllowed(strings(options.allow, "allow"));
    if (options.identical !== undefined) this.#identical = Boolean(options.identical);
    this.#indexTypos();
  }

  /**
   * The words looked for around a protected name unless `affixes` replaces
   * them: "support", "official", "team", "hr", "careers", "login" and the like.
   */
  static DEFAULT_AFFIXES = Object.freeze([...AFFIX_WORDS]);

  #indexTypos() {
    if (this.#typos > 0) {
      this.#names.typoTable(this.#typos);
      this.#labels.typoTable(this.#typos);
    }
  }

  static #clone(other) {
    const copy = new Protected([]);
    copy.#entries = other.#entries;
    copy.#names = other.#names;
    copy.#labels = other.#labels;
    copy.#endings = other.#endings;
    copy.#domains = other.#domains;
    copy.#domainDepth = other.#domainDepth;
    copy.#allowed = other.#allowed;
    copy.#allowedDomains = other.#allowedDomains;
    copy.#affixes = other.#affixes;
    copy.#typos = other.#typos;
    copy.#identical = other.#identical;
    return copy;
  }

  /**
   * How many edits still count as a typo of an entry: 0 turns typo matching
   * off, 1 is the default, 2 is the most (larger values mean 2). Returns a new list.
   */
  maxTypoDistance(n) {
    const copy = Protected.#clone(this);
    copy.#typos = edits(n);
    copy.#indexTypos();
    return copy;
  }

  /**
   * Replaces `Protected.DEFAULT_AFFIXES`: the words that, added to a
   * protected name, still make a finding. An empty list turns added words
   * off; digits around a name are always noticed. Returns a new list.
   */
  affixes(words) {
    const copy = Protected.#clone(this);
    copy.#affixes = new Affixes(strings(words, "affixes"));
    return copy;
  }

  /**
   * Adds names that are fine: a candidate equal to one of them (ignoring case
   * and a leading "@") is never a finding, and neither is a domain on the
   * allow list or any subdomain of it. Returns a new list.
   */
  allow(names) {
    const copy = Protected.#clone(this);
    copy.#allowed = new Set(this.#allowed);
    copy.#allowedDomains = new Set(this.#allowedDomains);
    copy.#addAllowed(strings(names, "allow"));
    return copy;
  }

  #addAllowed(names) {
    for (const name of names) {
      const trimmed = withoutAt(strip(name));
      if (!trimmed || longerThan(trimmed, MAX_CHARS)) continue;
      this.#allowed.add(casefold(trimmed));
      const registrable = entryDomain(trimmed)?.registrableDomain();
      if (registrable) this.#allowedDomains.add(canonical(registrable));
    }
  }

  /**
   * Also report a candidate that equals an entry, ignoring case and a leading
   * "@". For display names, where you already know the account is a
   * different one. Returns a new list.
   */
  identical(identical = true) {
    const copy = Protected.#clone(this);
    copy.#identical = Boolean(identical);
    return copy;
  }

  /** Number of entries in the list. */
  get size() {
    return this.#entries.length;
  }

  /** Number of entries in the list (the Rust name). */
  len() {
    return this.#entries.length;
  }

  /** True when the list has no entries; every check then returns null. */
  isEmpty() {
    return this.#entries.length === 0;
  }

  /** Does this display name copy a protected entry? A Finding with label "name", or null. */
  checkName(candidate) {
    return this.nameDetail(candidate)?.toFinding() ?? null;
  }

  /** `checkName` with the closeness score: a Detail, or null. */
  nameDetail(candidate) {
    return this.#person(wellFormed(candidate), NAME);
  }

  /** Does this user name (handle) copy a protected entry? A Finding with label "username", or null. */
  checkUsername(candidate) {
    return this.usernameDetail(candidate)?.toFinding() ?? null;
  }

  /** `checkUsername` with the closeness score: a Detail, or null. */
  usernameDetail(candidate) {
    return this.#person(wellFormed(candidate), USERNAME);
  }

  /** Does this domain (a host name or a URL) copy a protected entry? A Finding with label "domain", or null. */
  checkDomain(candidate) {
    return this.domainDetail(candidate)?.toFinding() ?? null;
  }

  /** `checkDomain` with the closeness score: a Detail, or null. */
  domainDetail(candidate) {
    candidate = wellFormed(candidate);
    const host = parseHost(candidate);
    if (host === null || host.registrable === null) return null;
    const at = host.registrable;
    const parent = host.join(at);
    const registrable = canonical(parent);
    if (this.#domains.has(registrable) || this.#allowedDomains.has(registrable)) return null;

    // A protected domain before the "@" of a URL that goes elsewhere.
    const user = userinfoHost(candidate)?.registrableDomain();
    const shown = user ? canonical(user) : null;
    if (shown !== null && this.#domains.has(shown)) {
      const verdict = new Verdict();
      verdict.add(
        BRAND_IN_USERINFO,
        0.8,
        `The protected domain ${shown} is written before the “@” of a link that goes to ${parent}.`,
      );
      verdict.atLeast(HIGH);
      return this.#detail(this.#domains.get(shown), DOMAIN, verdict);
    }

    // A protected domain, whole, among the subdomains.
    for (let end = at; end >= 1; end--) {
      for (let count = 2; count <= Math.min(this.#domainDepth, end); count++) {
        const run = canonical(host.labels.slice(end - count, end).join("."));
        const entry = this.#domains.get(run);
        if (entry !== undefined) {
          const verdict = new Verdict();
          verdict.add(BRAND_IN_SUBDOMAIN, 0.8, `The protected domain ${run} is used as a subdomain of ${parent}.`);
          verdict.atLeast(HIGH);
          this.#punycode(host, verdict);
          return this.#detail(entry, DOMAIN, verdict);
        }
      }
    }

    const label = [...host.written[at]];
    if (label.length <= MAX_CHARS) {
      const hit = this.#labels.search(label, this.#affixes, 0);
      if (hit !== null) return this.#labelDetail(host, label, hit, false);
      // The protected name as one hyphen-separated part.
      const parts = splitChars(label, "-");
      if (parts.length >= 2 && parts.length <= 8) {
        for (const part of parts) {
          const hit = this.#labels.search(part, NO_AFFIXES, 0);
          if (hit !== null && (!this.#labels.item(hit.item).weak || hit.kind !== IDENTICAL)) {
            const detail = this.#labelDetail(host, part, hit, true);
            if (detail !== null) return detail;
          }
        }
      }
      const typo = this.#labels.search(label, this.#affixes, this.#typos);
      if (typo !== null) return this.#labelDetail(host, label, typo, false);
    }

    // The protected name alone, or a look-alike of it, as a subdomain.
    const subs = host.written.slice(0, at).reverse().slice(0, 8);
    for (const sub of subs) {
      const chars = [...sub].slice(0, MAX_CHARS);
      const hit = this.#labels.search(chars, NO_AFFIXES, 0);
      if (hit === null) continue;
      const item = this.#labels.item(hit.item);
      const verdict = new Verdict();
      if (hit.kind === EXACT) {
        const facts = explain(this.#labels, hit, chars, NO_AFFIXES);
        facts.seps = null;
        facts.edge = [];
        this.#judge(DOMAIN, facts, item.weak, item.letters, verdict);
        if (verdict.reasons.length === 0) continue;
      } else if (hit.kind !== IDENTICAL) {
        continue;
      }
      verdict.add(
        BRAND_IN_SUBDOMAIN,
        0.6,
        `The protected name “${item.text}” is used as a subdomain of ${parent}.`,
      );
      this.#punycode(host, verdict);
      return this.#detail(item.entry, DOMAIN, verdict);
    }
    return null;
  }

  /** The result for a match on the registrable name of `host`, or on one hyphen-separated part of it. */
  #labelDetail(host, chars, hit, part) {
    const item = this.#labels.item(hit.item);
    const endings = this.#endings.get(hit.item) ?? [];
    const ending = host.suffix();
    const name = item.text;
    const verdict = new Verdict();
    const strong = !item.weak;

    if (hit.kind === IDENTICAL && !part) {
      // The same name under another ending. A name entry says nothing about
      // which domains are its own.
      if (endings.length === 0) return null;
      // "github.io" is a host for anyone's pages; "com.ru" is the protected
      // ending with more behind it.
      const extended = endings.some((e) => ending.startsWith(e) && ending.slice(e.length).startsWith("."));
      if (host.privateSuffix && !extended) {
        verdict.add(
          BRAND_IN_SUBDOMAIN,
          0.6,
          `The protected name “${name}” is registered under the shared domain ${ending}.`,
        );
      } else {
        verdict.add(TLD_SWAP, 0.85, tldDetail(ending, endings));
        if (endings.some((e) => lookalikeEnding(ending, e))) verdict.atLeast(MEDIUM);
      }
      this.#punycode(host, verdict);
      return this.#detail(item.entry, DOMAIN, verdict);
    }

    const facts = explain(this.#labels, hit, chars, this.#affixes);
    if (hit.kind === EXACT && endings.length === 0 && onlySeparators(facts) && !part) {
      return null; // "pavel-durov.com" for the name "Pavel Durov"
    }
    const words = facts.words;
    facts.words = [];
    if (part) {
      // The hyphens around the part are the combination, not a trick.
      facts.seps = null;
      facts.edge = [];
    }
    this.#judge(DOMAIN, facts, item.weak, item.letters, verdict);
    if (part) {
      verdict.add(
        COMBINED_DOMAIN,
        0.6,
        `The protected name “${name}” is combined with other words in a different domain.`,
      );
    } else if (words.length) {
      const plural = words.length === 1 ? "word" : "words";
      verdict.add(
        COMBINED_DOMAIN,
        0.7,
        `The protected name “${name}” is combined with the ${plural} ${quoted(words)} in a different domain.`,
      );
      if (strong) verdict.atLeast(MEDIUM);
    }
    if (facts.edit !== null) {
      // Only the slips of a typing hand, in a name long enough that no other
      // word is likely to sit one slip away.
      const slip = ["doubled", "undoubled", "swapped"].includes(facts.edit.kind);
      if (slip && item.letters >= 8) verdict.atLeast(MEDIUM);
    }
    const sameEnding = endings.includes(ending);
    if (endings.length && !sameEnding && hit.kind !== AFFIX && !part) {
      verdict.add(TLD_SWAP, 0.85, tldDetail(ending, endings));
    }
    if (verdict.reasons.length === 0) return null;
    this.#punycode(host, verdict);
    return this.#detail(item.entry, DOMAIN, verdict);
  }

  /** Adds the `punycode` reason for an internationalized host. */
  #punycode(host, verdict) {
    if (!host.idn) return;
    const ascii = host.ascii();
    if (ascii !== null) {
      verdict.add(
        PUNYCODE,
        1,
        `Internationalized domain name: it reads as ${host.join(0)} and is encoded as ${ascii}.`,
      );
    }
  }

  /** The check shared by display names and user names. */
  #person(candidate, mode) {
    const chars = prepare(candidate);
    if (chars.length === 0) return null;
    const plain = casefold(chars.join(""));
    if (this.#allowed.has(plain)) return null;
    const hit = this.#names.search(chars, this.#affixes, this.#typos);
    if (hit === null) return null;
    const item = this.#names.item(hit.item);
    const what = mode[1];
    const verdict = new Verdict();
    if (hit.kind === IDENTICAL) {
      if (!this.#identical) return null;
      verdict.add(IDENTICAL_CODE, 1, `The same ${what} as the protected one, ignoring case.`);
      verdict.atLeast(MEDIUM);
      return this.#detail(item.entry, mode, verdict);
    }
    const facts = explain(this.#names, hit, chars, this.#affixes);
    this.#judge(mode, facts, item.weak, item.letters, verdict);
    if (facts.words.length) {
      const plural = facts.words.length === 1 ? "word" : "words";
      verdict.add(ADDED_WORD, 0.75, `The ${plural} ${quoted(facts.words)} added to the protected ${what}.`);
      // "teammate" is not "mate" with a word added.
      if (!item.weak && (item.letters >= 5 || !facts.glued)) verdict.atLeast(MEDIUM);
    }
    if (verdict.reasons.length === 0) {
      // Nothing but hidden characters or decoration at the ends.
      const hiddenChars = hidden(chars);
      if (hiddenChars.length === 0) {
        verdict.add(SEPARATORS, 0.9, `Written differently around the protected ${what}.`);
      } else {
        verdict.add(INVISIBLE_CHARACTERS, 0.98, `Invisible characters around the ${what}: ${codePoints(hiddenChars)}.`);
      }
    }
    return this.#detail(item.entry, mode, verdict);
  }

  /**
   * Turns the facts every mode shares into reasons, score and confidence.
   * Added words are left to the caller.
   */
  #judge(mode, facts, weakEntry, letters, verdict) {
    const strong = !weakEntry;
    const what = mode[1];
    const domain = mode === DOMAIN;
    // Other spellings of one name count as the name itself.
    const sameName = this.#identical ? MEDIUM : LOW;
    const list = (test) => {
      const items = facts.swaps.filter((s) => test(s.class)).map((s) => `${describe(s.cand)} in place of ${describe(s.prot)}`);
      if (items.length === 0) return null;
      const shown = items.slice(0, 4).join(", ");
      return items.length <= 4 ? shown : `${shown} and ${items.length - 4} more`;
    };
    let items = list((c) => c === CONFUSABLE);
    if (items !== null) {
      verdict.add(CONFUSABLE_CHARACTERS, 0.95, `Look-alike characters: ${items}.`);
      verdict.atLeast(strong ? HIGH : MEDIUM);
    }
    if (facts.invisible.length) {
      verdict.add(INVISIBLE_CHARACTERS, 0.98, `Invisible characters inside the ${what}: ${codePoints(facts.invisible)}.`);
      verdict.atLeast(strong ? HIGH : MEDIUM);
    }
    items = list((c) => c === DIGIT_SWAP);
    if (items !== null) {
      verdict.add(DIGIT_SUBSTITUTION, 0.88, `Digits in place of letters: ${items}.`);
      if (strong) verdict.atLeast(HIGH);
      else if (domain) verdict.atLeast(MEDIUM);
    }
    items = list((c) => c === ASCII_ONE || c === ASCII_PAIR);
    if (items !== null) {
      verdict.add(ASCII_LOOKALIKE, 0.92, `Letters that read alike: ${items}.`);
      const sure = facts.swaps.some((s) => s.class === ASCII_ONE || (s.class === ASCII_PAIR && letters >= s.min));
      if (sure && strong) verdict.atLeast(HIGH);
      else if (sure && domain) verdict.atLeast(MEDIUM);
    }
    const edit = facts.edit;
    if (edit !== null) {
      const l = (c) => `“${c}”`;
      let how = "";
      switch (edit.kind) {
        case "swapped":
          how = `${l(edit.a)} and ${l(edit.b)} are swapped`;
          break;
        case "doubled":
          how = `${l(edit.c)} is doubled`;
          break;
        case "undoubled":
          how = `the doubled ${l(edit.c)} is written once`;
          break;
        case "dropped":
          how = `${l(edit.c)} is left out`;
          break;
        case "added":
          how = `${l(edit.c)} is added`;
          break;
        case "replaced":
          how = `${l(edit.with)} is written in place of ${l(edit.from)}`;
          break;
      }
      const two = edit.kind === "two";
      const count = two ? 2 : 1;
      const detail = two
        ? `Two edits away from the protected ${what}.`
        : `One edit away from the protected ${what}: ${how}.`;
      const factor = f32(f32(0.9) * Math.max(f32(1 - f32(count / f32(Math.max(letters, 1)))), 0));
      verdict.add(TYPO_CODE, factor, detail);
    }
    items = list((c) => c === ACCENT);
    if (items !== null) {
      verdict.add(ACCENT_MARKS, 0.92, `Accent marks added or removed: ${items}.`);
      if (mode === NAME) verdict.atLeast(sameName);
      else if (strong) verdict.atLeast(MEDIUM);
    }
    items = list((c) => c === VARIANT);
    if (items !== null) {
      verdict.add(LETTER_VARIANT, 0.92, `Another way to write the same letter: ${items}.`);
      if (mode === NAME) verdict.atLeast(sameName);
      else if (mode === USERNAME && strong) verdict.atLeast(MEDIUM);
      else if (mode === DOMAIN) verdict.atLeast(strong ? HIGH : MEDIUM);
    }
    const seps = facts.seps;
    if (seps !== null && seps.kind === "added") {
      verdict.add(SEPARATORS, 0.9, `Separators added inside the ${what}: ${quoted(seps.chars.slice(0, 3))}.`);
      // One or two are how an honest namesake writes the name; a name spelled
      // out letter by letter is not. A domain has no honest reason for either.
      if (strong && (domain || seps.count >= 3)) verdict.atLeast(MEDIUM);
      else if (mode === NAME) verdict.atLeast(sameName);
    } else if (seps !== null) {
      const how = seps.kind === "removed" ? "removed from" : "moved or changed inside";
      verdict.add(SEPARATORS, 0.9, `Separators ${how} the ${what}.`);
      const spelledOut = seps.kind === "changed" && seps.more >= 3;
      if (strong && spelledOut) verdict.atLeast(MEDIUM);
      else if (mode === NAME) verdict.atLeast(sameName);
      else if (domain && strong) verdict.atLeast(MEDIUM);
    } else if (facts.edge.length) {
      verdict.add(SEPARATORS, 0.9, `Characters added around the ${what}: ${quoted(facts.edge.slice(0, 3))}.`);
    }
    if (facts.digits) {
      verdict.add(ADDED_DIGITS, 0.85, `Digits “${facts.digits}” added to the protected ${what}.`);
    }
    if (facts.scripts.length) {
      verdict.add(MIXED_SCRIPT, 1, `Letters of different scripts in one ${what}: ${facts.scripts.join(", ")}.`);
    }
    // A typo is never the strongest kind of evidence.
    if (edit !== null) verdict.confidence = Math.min(verdict.confidence, MEDIUM);
  }

  #detail(entry, mode, verdict) {
    const original = this.#entries[entry];
    if (original === undefined) return null;
    const reasons = verdict.reasons
      .map((r, order) => [r, order])
      .sort((a, b) => a[0][0] - b[0][0] || a[1] - b[1])
      .map(([[code, detail]]) => ({ code: REASON_CODES[code], detail }));
    const score = shortest(Math.min(Math.max(verdict.score, 0), 1));
    return new Detail(original, mode[0], score, CONFIDENCE[verdict.confidence], reasons);
  }
}

/**
 * A single-precision score as the shortest decimal that reads back as the
 * same single-precision number: 0.95, not 0.949999988079071. This is also how
 * the Rust crate prints and serializes it.
 */
function shortest(x) {
  for (let digits = 1; digits < 10; digits++) {
    const y = Number(x.toPrecision(digits));
    if (f32(y) === x) return y;
  }
  return x;
}

/** The number of typo edits from an option value: 0, 1 or 2. */
function edits(n) {
  if (typeof n !== "number" || Number.isNaN(n) || n < 0) {
    throw new TypeError("maxTypoDistance must be a number of edits, 0 or more");
  }
  return Math.min(Math.floor(n), 2);
}

/** Splits an array of characters at every `sep`. */
function splitChars(chars, sep) {
  const out = [[]];
  for (const c of chars) {
    if (c === sep) out.push([]);
    else out[out.length - 1].push(c);
  }
  return out;
}

/** True when nothing but separators inside the name differs. */
const onlySeparators = (facts) =>
  facts.swaps.length === 0 &&
  facts.invisible.length === 0 &&
  facts.words.length === 0 &&
  facts.digits === "" &&
  facts.edit === null;

/** True when `ending` passes for the protected ending: one edit from an ending of three letters or more. */
function lookalikeEnding(ending, protectedEnding) {
  if ([...protectedEnding].length < 3 || protectedEnding.includes(".") || ending.includes(".")) return false;
  const ds = prefixDistances([...ending], [...protectedEnding], 1);
  return ds[ds.length - 1] === 1;
}

function tldDetail(ending, endings) {
  const shown = endings.slice(0, 3).map((e) => `.${e}`);
  return `The same name under a different ending: .${ending} in place of ${shown.join(", ")}.`;
}

/**
 * The registrable domain of a host name or URL: the public suffix plus one
 * label, lower-case, punycode decoded. null when the input holds no domain
 * name or is a public suffix itself. Reads at most the first 4,096 characters.
 */
export function registrableDomain(hostOrUrl) {
  return parseHost(wellFormed(hostOrUrl))?.registrableDomain() ?? null;
}
