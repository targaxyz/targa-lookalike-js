// Compiled in CI (tsc --noEmit) to check the published types.
import {
  DEFAULT_AFFIXES,
  Detail,
  impersonates,
  isConfusable,
  Protected,
  PUBLIC_SUFFIX_LIST_VERSION,
  REASON_CODES,
  registrableDomain,
  scripts,
  skeletonDistance,
  type Finding,
  type Match,
  type ReasonCode,
} from "targa-lookalike";

const match: Match | null = impersonates("binance_support", ["binance"], { maxDistance: 1, affixes: DEFAULT_AFFIXES });
const kind: "identical" | "confusable" | "separator" | "affix" | "typo" | undefined = match?.kind;
const same: boolean = isConfusable("a", "b", { ignoreCase: true });
const used: Set<string> = scripts("abc");
const distance: number = skeletonDistance("a", "b");

const list = new Protected(["Pavel Durov", "binance", "acme.com"], { maxTypoDistance: 2, allow: ["binance_support"] })
  .affixes([...Protected.DEFAULT_AFFIXES, "vip"])
  .identical(true);
const finding: Finding | null = list.checkName("Pаvel Durov");
const confidence: "low" | "medium" | "high" | undefined = finding?.confidence;
const username: Finding | null = list.checkUsername("b1nance");
const domain: Finding | null = list.checkDomain("https://acme-careers.com/apply");
const detail: Detail | null = list.domainDetail("acme.co");
const score: number | undefined = detail?.score;
const main: string | undefined = detail?.mainReason();
const again: Finding | undefined = detail?.toFinding();
const size: number = list.size + list.len();
const empty: boolean = list.isEmpty();
const codes: readonly ReasonCode[] = REASON_CODES;
const registrable: string | null = registrableDomain("login.acme.co.uk");
const psl: string = PUBLIC_SUFFIX_LIST_VERSION;
export { kind, same, used, distance, confidence, username, domain, score, main, again, size, empty, codes, registrable, psl };
