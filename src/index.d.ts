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
