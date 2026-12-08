// Compiled in CI (tsc --noEmit) to check the published types.
import { DEFAULT_AFFIXES, impersonates, isConfusable, scripts, skeletonDistance, type Match } from "targa-lookalike";

const match: Match | null = impersonates("binance_support", ["binance"], { maxDistance: 1, affixes: DEFAULT_AFFIXES });
const kind: "identical" | "confusable" | "separator" | "affix" | "typo" | undefined = match?.kind;
const same: boolean = isConfusable("a", "b", { ignoreCase: true });
const used: Set<string> = scripts("abc");
const distance: number = skeletonDistance("a", "b");
export { kind, same, used, distance };
