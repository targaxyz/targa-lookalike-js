import type { Confidence, Finding, Reason } from "targa-finding";

export type { Confidence, Finding, Reason } from "targa-finding";

/** Unicode version of the bundled data, for example "18.0.0". */
export declare const UNICODE_VERSION: string;

/** How a name copies a protected one. */
export type MatchKind = "identical" | "confusable" | "separator" | "affix" | "typo";

/** What {@link impersonates} found. */
export interface Match {
  /** The name being copied, exactly as you passed it. */
  readonly protected: string;
  readonly kind: MatchKind;
}

export interface ImpersonatesOptions {
  /** Also report the very same name (ignoring case and a leading "@"). Default false. */
  identical?: boolean;
  /** Report names within this many edits as "typo". Default 0 (off). */
  maxDistance?: number;
  /** Words to ignore around a name; replaces {@link DEFAULT_AFFIXES}. */
  affixes?: Iterable<string>;
}

/** The UTS #39 skeleton of `s`. For comparison only, never for display. */
export declare function skeleton(s: string): string;

/**
 * True when `a` and `b` share a skeleton, so they can pass for each other.
 * Identical strings count; check `a !== b` when looking for imitations.
 */
export declare function isConfusable(a: string, b: string, options?: { ignoreCase?: boolean }): boolean;

/** Scripts used in `s` by Unicode long name ("Latin", "Cyrillic"), ignoring digits, punctuation and marks. */
export declare function scripts(s: string): Set<string>;

/** True when `s` mixes scripts that are not normally written together. */
export declare function mixedScript(s: string): boolean;

/** Other scripts in which every letter of `s` has a look-alike. */
export declare function wholeScriptConfusables(s: string): Set<string>;

/** True when two different host names look the same; punycode is decoded. Pass host names, not URLs. */
export declare function isLookalikeDomain(a: string, b: string): boolean;

/** Edit distance between the skeletons of `a` and `b` (adjacent swaps count as one). */
export declare function skeletonDistance(a: string, b: string): number;

/** Words imitators add around a name: "binance_support", "official_binance". */
export declare const DEFAULT_AFFIXES: readonly string[];

/**
 * Does `name` pass for one of the `protectedNames`? Returns the match or `null`.
 * Compare account ids first: the function does not know who owns a name.
 */
export declare function impersonates(
  name: string,
  protectedNames: Iterable<string>,
  options?: ImpersonatesOptions,
): Match | null;

// --- the protected list ------------------------------------------------------

/** Every reason code a finding can carry, strongest evidence first. */
export type ReasonCode =
  | "brand_in_userinfo"
  | "brand_in_subdomain"
  | "confusable_characters"
  | "invisible_characters"
  | "digit_substitution"
  | "ascii_lookalike"
  | "typo"
  | "combined_domain"
  | "added_word"
  | "accent_marks"
  | "letter_variant"
  | "separators"
  | "tld_swap"
  | "added_digits"
  | "identical"
  | "mixed_script"
  | "punycode";

/** Every reason code, strongest evidence first: a finding lists its reasons in this order. */
export declare const REASON_CODES: readonly ReasonCode[];

/** Snapshot of the bundled Public Suffix List: its VERSION line, for example "2026-12-08_20-45-04_UTC". */
export declare const PUBLIC_SUFFIX_LIST_VERSION: string;

/**
 * The registrable domain of a host name or URL (the public suffix plus one
 * label), lower-case with punycode decoded: "acme.co.uk" for
 * "https://login.acme.co.uk/x". null when there is no domain name in the
 * input or it is a public suffix itself.
 */
export declare function registrableDomain(hostOrUrl: string): string | null;

export interface ProtectedOptions {
  /** Edits that still count as a typo: 0 (off), 1 (the default) or 2. Larger values mean 2. */
  maxTypoDistance?: number;
  /** Replaces {@link Protected.DEFAULT_AFFIXES}; an empty list turns added words off. */
  affixes?: Iterable<string>;
  /** Names and domains that are fine: your real support handle, a regional site. */
  allow?: Iterable<string>;
  /** Also report a candidate equal to an entry, ignoring case. Default false. */
  identical?: boolean;
}

/** A finding with a closeness score from 0 to 1 for ranking. The score is not a probability. */
export declare class Detail {
  /** The protected entry that was copied, exactly as given. */
  readonly protected: string;
  /** What was checked. */
  readonly label: "name" | "username" | "domain";
  /** How close the candidate is to the entry, 0 to 1 (the Rust crate's single-precision value). */
  readonly score: number;
  readonly confidence: Confidence;
  /** Why, strongest evidence first. */
  readonly reasons: Reason[];
  /** The code of the main reason: the first one. */
  mainReason(): string;
  /** The same result as a Finding of kind "lookalike". */
  toFinding(): Finding;
}

/**
 * A list of names, usernames and domains to protect, indexed once so that
 * many candidates can be checked quickly. Each check returns a Finding (kind
 * "lookalike", the protected entry as `value`) or null. The option methods
 * return a new list and leave the one they are called on unchanged.
 */
export declare class Protected {
  /** The words looked for around a protected name: "support", "official", "team", "hr", "careers", "login", ... */
  static readonly DEFAULT_AFFIXES: readonly string[];

  constructor(names: Iterable<string>, options?: ProtectedOptions);

  /** Returns a new list with typos within `edits` edits (0, 1 or 2). */
  maxTypoDistance(edits: number): Protected;
  /** Returns a new list with these affix words in place of {@link Protected.DEFAULT_AFFIXES}. */
  affixes(words: Iterable<string>): Protected;
  /** Returns a new list where these names and domains (and subdomains) are never findings. */
  allow(names: Iterable<string>): Protected;
  /** Returns a new list that also reports a candidate equal to an entry. */
  identical(identical?: boolean): Protected;

  /** Number of entries. */
  readonly size: number;
  /** Number of entries (the Rust name). */
  len(): number;
  /** True when the list has no entries. */
  isEmpty(): boolean;

  /** Does this display name copy an entry? Label "name". */
  checkName(candidate: string): Finding | null;
  /** Does this username (handle) copy an entry? Label "username". A leading "@" is ignored. */
  checkUsername(candidate: string): Finding | null;
  /** Does this domain (a host name or a URL) copy an entry? Label "domain". */
  checkDomain(candidate: string): Finding | null;
  nameDetail(candidate: string): Detail | null;
  usernameDetail(candidate: string): Detail | null;
  domainDetail(candidate: string): Detail | null;
}
