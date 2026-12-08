// Replays answers recorded from the Python package (scripts/make-vectors.py),
// so the two ports stay in step.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import * as tl from "targa-lookalike";

const v = JSON.parse(readFileSync(new URL("./vectors.json", import.meta.url), "utf8"));
const sorted = (set) => [...set].sort();

test("same Unicode data as the Python package", () => {
  assert.equal(tl.UNICODE_VERSION, v.unicode);
  assert.deepEqual([...tl.DEFAULT_AFFIXES].sort(), v.default_affixes);
});

test(`single strings (${v.single.length})`, () => {
  for (const row of v.single) {
    const label = JSON.stringify(row.s);
    assert.equal(tl.skeleton(row.s), row.skeleton, `skeleton ${label}`);
    assert.deepEqual(sorted(tl.scripts(row.s)), row.scripts, `scripts ${label}`);
    assert.equal(tl.mixedScript(row.s), row.mixed, `mixedScript ${label}`);
    assert.deepEqual(sorted(tl.wholeScriptConfusables(row.s)), row.whole, `wholeScriptConfusables ${label}`);
  }
});

test(`pairs (${v.pairs.length})`, () => {
  for (const row of v.pairs) {
    const label = JSON.stringify([row.a, row.b]);
    assert.equal(tl.isConfusable(row.a, row.b), row.confusable, `isConfusable ${label}`);
    assert.equal(tl.isConfusable(row.a, row.b, { ignoreCase: true }), row.confusable_ignore_case, `ignoreCase ${label}`);
    assert.equal(tl.skeletonDistance(row.a, row.b), row.distance, `skeletonDistance ${label}`);
  }
});

test(`domains (${v.domains.length})`, () => {
  for (const row of v.domains) {
    assert.equal(tl.isLookalikeDomain(row.a, row.b), row.lookalike, JSON.stringify([row.a, row.b]));
  }
});

test(`impersonation (${v.impersonation.length})`, () => {
  for (const [si, pi, oi, expected] of v.impersonation) {
    const name = v.single[si].s;
    const o = v.option_sets[oi];
    const options = { identical: o.identical, maxDistance: o.max_distance, affixes: o.affixes };
    const got = tl.impersonates(name, v.protected_sets[pi], options);
    assert.deepEqual(
      got && [got.protected, got.kind],
      expected,
      `impersonates(${JSON.stringify(name)}, set ${pi}, ${JSON.stringify(o)})`,
    );
  }
});
