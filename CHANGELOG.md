# Changelog

All notable changes to this package. Versions follow [semantic versioning](https://semver.org).

## 0.3.0 (2026-12-11)

The JavaScript port of the Rust crate targa-lookalike 0.3.0. Everything in
0.2.1 is unchanged and gives the same answers; this release adds.

- `Protected`: a reusable list of the names, usernames and domains you
  protect, with `checkName`, `checkUsername` and `checkDomain`. Matches by
  look-alike characters, separators and added words are hash look-ups, so a
  check does not slow down as the list grows; typo matching is bounded.
  Options (constructor or chainable methods): `maxTypoDistance`, `affixes`,
  `allow`, `identical`. `size`, `len()`, `isEmpty()`,
  `Protected.DEFAULT_AFFIXES`.
- Findings in the shared Targa shape (the new dependency `targa-finding`):
  kind `"lookalike"`, label `name`, `username` or `domain`, the protected
  entry as the value, a confidence and reasons with stable codes
  (`REASON_CODES`) and a plain sentence each.
- `Detail`, from `nameDetail`, `usernameDetail` and `domainDetail`: the same
  result with a `score` from 0 to 1 for ranking, `mainReason()` and
  `toFinding()`.
- Domain checks by registrable domain, with the Public Suffix List
  (2026-12-08) bundled: look-alike names, the brand with words added, the
  same name under another ending, the brand as a subdomain of another domain
  and the brand before the "@" of a URL. `registrableDomain` and
  `PUBLIC_SUFFIX_LIST_VERSION`.
- Tests that replay 20,643 checks and 4,766 registrable domains recorded from
  the Rust crate, its two corpora of honest names and copies (same rates as
  Rust), and inputs built to be slow.
- `scripts/build-data.mjs` also writes `src/psl.js` and the mark, letter and
  combining-class tables; `scripts/rust-dump` records the Rust answers.
- The package now depends on `targa-finding`; its licence expression names
  the Unicode License and the MPL-2.0 of the suffix list data.
- Trimming and trailing-dot removal in the existing functions run in linear
  time on any input (same answers).

## 0.2.1 (2026-12-10)

- Catch all-caps capital-I domain spoofs
- Catch capital-I and ideographic-dot domain spoofs
- Linear affix cores

## 0.2.0 (2026-12-08)

- Release workflow: publish on a GitHub release or by hand
- JavaScript port of targa-lookalike 0.2.0: look-alike names, domains and impersonates() on Unicode UTS #39 data
