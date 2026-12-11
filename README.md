# targa-lookalike (JavaScript)

[![Tests](https://github.com/targaxyz/targa-lookalike-js/actions/workflows/test.yml/badge.svg)](https://github.com/targaxyz/targa-lookalike-js/actions/workflows/test.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

Detect fake staff accounts, copycat usernames and look-alike domains in JavaScript and TypeScript, using public Unicode data and the Public Suffix List.

A platform (a chat app, a dating app, a job board, a marketplace) has names
other people must not pass for: its staff and admins, its brand, the employers
that post on it, its own domains. Give this library that list. For any display
name, username or domain it tells you which entry is being copied, how
closely, and why, in plain words:

```js
import { Protected } from "targa-lookalike";

// Everything you protect, in one list.
const protectedList = new Protected(["Pavel Durov", "binance", "acme.com"]);

// A fake staff account: a display name with a Cyrillic "а".
protectedList.checkName("Pаvel Durov");
// {
//   kind: "lookalike", label: "name", value: "Pavel Durov", confidence: "high",
//   reasons: [
//     { code: "confusable_characters", detail: "Look-alike characters: Cyrillic а (U+0430) in place of Latin a." },
//     { code: "mixed_script", detail: "Letters of different scripts in one name: Cyrillic, Latin." },
//   ],
// }

// A copycat username: a digit for a letter, and "support" added.
protectedList.checkUsername("@b1nance_support").reasons.map((r) => r.code);
// ["digit_substitution", "added_word"]

// A fake employer domain: the brand plus a word. The brand in a subdomain.
protectedList.checkDomain("https://acme-careers.net/apply").reasons[0].code; // "combined_domain"
protectedList.checkDomain("acme.com.evil.example").reasons[0].code;               // "brand_in_subdomain"

// Somebody else, and the real thing.
protectedList.checkName("Pavel Petrov");       // null
protectedList.checkDomain("careers.acme.com"); // null
```

It is a general tool against spam, scams and abuse on any platform that shows
names or links. It compares strings: it does not know who owns a name, so you
supply the list and decide what to do with a finding.

Underneath are the building blocks, usable on their own: the mechanisms of
[Unicode Technical Standard #39](https://www.unicode.org/reports/tr39/)
(confusable skeletons, script detection, mixed-script and whole-script
checks), a host name comparison, and the older one-call check `impersonates`.

ES modules, TypeScript types included, Unicode data and the Public Suffix List
bundled (nothing is read or downloaded at run time). Runs in Node.js 18+,
Deno, Bun and browsers. One dependency:
[`targa-finding`](https://github.com/targaxyz/targa-finding-js), the small
result type shared by the Targa tools. It is the JavaScript port of the Rust
crate [`targa-lookalike`](https://github.com/targaxyz/targa-lookalike-rs) 0.3.0
and gives the same answers: the tests replay 20,643 checks recorded from the
Rust crate, and 8,000 answers of the building blocks recorded from the Python
package [`targa-lookalike`](https://github.com/targaxyz/targa-lookalike-py).

## Install

```sh
npm install targa-lookalike
```

It is on npm as [`targa-lookalike`](https://www.npmjs.com/package/targa-lookalike) and works with pnpm, yarn, Bun and Deno (`npm:targa-lookalike`).

## What each check catches

| Trick | Example (protected entry) | `checkName` | `checkUsername` | `checkDomain` | Reason code |
|---|---|---|---|---|---|
| Look-alike letters from another script | "Pаvel" with a Cyrillic "а" | yes | yes | yes | `confusable_characters` |
| Invisible characters between letters | "Pa​vel" with a zero-width space | yes | yes | yes | `invisible_characters` |
| Digits for letters | "adm1n", "supp0rt", "t3legram" | yes | yes | yes | `digit_substitution` |
| Plain letters that read alike | "telegrarn" (rn/m), "vvhatsapp" (vv/w), "clurov" (cl/d), "paypaI" (capital I for l) | yes | yes | yes | `ascii_lookalike` |
| A typo: a letter doubled, dropped, swapped, changed | "binnance", "telgram", "binanse" | yes | yes | yes | `typo` |
| A word added | "Binance Support", "official_binance", "acme_hr" | yes | yes | | `added_word` |
| The brand plus words, on a different domain | "acme-careers.net", "acmejobs.net", "login-acme.com" (acme.com) | | | yes | `combined_domain` |
| Separators added, removed or moved | "b.i.n.a.n.c.e", "pavel.durov" for "pavel_durov", "pay-pal.com" | yes | yes | yes | `separators` |
| Digits added at the ends | "binance24" | yes | yes | yes | `added_digits` |
| Accents added or removed | "Pável", "telegrám.org" | yes | yes | yes | `accent_marks` |
| Another way to write a letter | Persian "ی" for Arabic "ي", dotless "ı" for "i" | yes | yes | yes | `letter_variant` |
| The same name under a different ending | "acme.cm", "acme.com.co" (acme.com) | | | yes | `tld_swap` |
| The brand as a subdomain of something else | "acme.com.evil.example", "acme.example.net" | | | yes | `brand_in_subdomain` |
| The brand before the "@" of a link | "https://acme.com@evil.example" | | | yes | `brand_in_userinfo` |
| An identical name, when you ask for it | "pavel durov" | yes | yes | | `identical` |

Two more codes add detail: `mixed_script` (the candidate mixes scripts in one
name) and `punycode` (the domain is internationalized; the detail shows it
decoded and encoded, "pаypal.com" and "xn--pypal-4ve.com"). `REASON_CODES`
lists all of them, strongest evidence first; a finding lists its reasons in
that order, so the first is the main one.

`checkDomain` takes a host name or a URL and compares registrable domains (the
public suffix plus one label), so "login.acme.co.uk" is judged as
"acme.co.uk". A protected domain and its subdomains are never findings.

## The result

Every check returns a `Finding` or `null`. `Finding` is the plain object
shared by the Targa tools (from [`targa-finding`](https://github.com/targaxyz/targa-finding-js)):

| Field | Value |
|---|---|
| `kind` | `"lookalike"` |
| `label` | `"name"`, `"username"` or `"domain"` |
| `value` | the protected entry that is copied, exactly as you gave it |
| `confidence` | `"high"`, `"medium"` or `"low"` |
| `reasons` | one or more `{ code, detail }`: a stable snake_case code and one plain sentence |

The finding has no `span` or `field`: set them yourself when you check one
field of a larger record. `toRust(finding)` from `targa-finding` gives the
exact JSON the Rust crate produces.

`nameDetail`, `usernameDetail` and `domainDetail` return the same result as a
`Detail` (`protected`, `label`, `score`, `confidence`, `reasons`, with
`mainReason()` and `toFinding()`), which adds a numeric `score`.

**Confidence** says how sure the check is that this is a copy and not an
honest name. Act on `"high"`; review `"medium"`; treat `"low"` as a hint to
add to other signals. Look-alike and invisible characters, digits for letters
and the brand inside another domain are `"high"`. Added words, combined
domains and spelled-out names are `"medium"`. What an honest namesake also
does (a typo away, digits or an underscore at the end, another country's
ending) is `"low"`.

**Score** says how close the candidate is to the protected entry, from 0 to 1.
It starts at 1 and is multiplied by one factor per kind of change:

| Change | Factor |
|---|---|
| `identical` | 1.0 |
| `invisible_characters` | 0.98 |
| `confusable_characters` | 0.95 |
| `ascii_lookalike`, `accent_marks`, `letter_variant` | 0.92 |
| `separators` | 0.90 |
| `digit_substitution` | 0.88 |
| `added_digits`, `tld_swap` | 0.85 |
| `brand_in_userinfo` | 0.80 |
| `brand_in_subdomain` | 0.80 for the whole domain, 0.60 for the name alone |
| `added_word` | 0.75 |
| `combined_domain` | 0.70 with a known word, 0.60 otherwise |
| `typo` | 0.9 × (1 − edits ÷ letters of the entry) |

"Pаvel Durov" scores 0.95; "b1nance_support" scores 0.88 × 0.75 = 0.65999997.
The arithmetic is single precision, as in the Rust crate, and the score is the
shortest decimal for that value. It is a ranking aid, for sorting a review
queue or choosing between matches, not a probability.

## Options

```js
import { Protected } from "targa-lookalike";

const list = new Protected(["binance", "binance.com"], {
  maxTypoDistance: 2,                       // 0 = no typos, 1 = default, 2 = most
  affixes: ["support", "vip"],              // replace the default word list
  allow: ["@Binance_Support", "binance.us"], // real accounts and sites that would match
  identical: true,                          // also report the same name on another account
});

list.checkUsername("binance_support"); // null: allowed
list.checkUsername("binance_vip");     // a finding
list.checkDomain("www.binance.us");    // null: allowed
list.checkName("BINANCE");             // a finding: identical
```

The same settings are methods with the Rust names, each returning a new list
and leaving the one it is called on unchanged:
`new Protected(names).maxTypoDistance(2).affixes(["support", "vip"]).allow([...]).identical(true)`.

| Option | Default | What it does |
|---|---|---|
| `maxTypoDistance` | 1 | Edits that still count as a typo. Two edits apply only to entries of ten letters or more. |
| `affixes` | `Protected.DEFAULT_AFFIXES` | The words that make "name + word" a finding ("support", "official", "team", "hr", "careers", "login" and about 100 more). |
| `allow` | none | Names and domains that are fine: your real support handle, a regional site. |
| `identical` | `false` | Report a candidate equal to an entry. For display names, where the account is known to be a different one. |

Entries that are domains ("acme.com", "shop.acme.co.uk", a URL) are told apart
by their ending, which must be in the Public Suffix List. Every other entry is
a name. A domain that is exactly a name entry ("acme.net" for the entry
"Acme") is not a finding, because the list does not say which domains are
yours: list your real domains.

## False alarms

Real people share names and short names collide, so the checks hold back
where honest strings look the same:

- **Weak entries.** An entry of three letters or fewer (one character in
  Chinese, Japanese or Korean), or a single common first name ("Anna",
  "Alex"), is shared by many honest people. Only look-alike and invisible
  characters reach `"medium"` for it; everything else is `"low"`, and it gets
  no typo matching.
- **Typos scale with length.** None below five letters, one edit for five to
  nine, two from ten on. In names and usernames a typo alone is always
  `"low"`: real names sit one edit apart ("Maria Garcia" and "Mario Garcia").
  In domains only a doubled, undoubled or swapped letter in a name of eight
  letters or more is `"medium"` ("microsooft.com").
- **Identical names** are reported only when asked. Other spellings of one
  display name (accents, "ی" for "ي", separators removed: "Mary Ann" and
  "Maryann") are `"low"` unless identical names are reported.
- **What a namesake picks.** Digits or punctuation at the ends
  ("johnsmith1", "anna_") and one or two separators ("john.smith") are
  `"low"`. Three or more added separators ("b.i.n.a.n.c.e") are `"medium"`.
- **Letter pairs.** "rn" for "m" and "vv" for "w" count with confidence from
  seven letters, "cl" for "d" from eight: short words differ in just that way
  ("modern" and "modem", "Clara" and "Dara").
- **A capital "L" is not an "I".** A capital "I", a small "l" and a digit "1"
  are drawn alike; a capital "L" and a small "i" are not, so "Lan" does not
  match "Ian".
- **Words glued to short names.** "teammate" is not "mate" with a word added.
- **Brand inside a longer word.** In a domain the brand must be the whole
  name, a whole hyphen-separated part, or the name with known words around
  it. "macmeyer-demo.com" does not contain "acme".
- **The same name under another ending** is often an unrelated company or a
  national site: `"low"`. It is `"medium"` only when the ending itself is one
  edit from the protected one (".co", ".cm" for ".com").
- **Emoji and decoration** after a name are not hidden characters, and a
  zero-width joiner is ordinary spelling in Persian or Hindi.

Two files of test cases from the Rust crate hold the checks to this, and the
tests replay them with the same results as Rust:

| File | Pairs | Result with the default settings |
|---|---|---|
| `test/data/innocent.json` | 499 honest pairs (177 names, 148 usernames, 174 domains) | 298 give no finding, 200 a `"low"` hint; 1 (0.2%) gives a `"medium"` finding and is marked as a known false alarm |
| `test/data/lookalikes.json` | 447 copies (146 names, 140 usernames, 161 domains) in Latin, Cyrillic, Greek, Armenian, Arabic, Hebrew, Han, Japanese, Korean, Thai, Devanagari and Georgian | 442 (98.9%) are found with the expected main reason; 324 (72.5%) at `"medium"` or `"high"`; 5 are marked as known misses |

The pairs were written by hand; they measure these rules, not traffic on a
real platform.

## API

| Name | What it is |
|---|---|
| `new Protected(names, { maxTypoDistance, affixes, allow, identical })` | The list you protect: display names, usernames (with or without "@"), brands and domains, in any mix. Empty entries and entries over 128 characters are skipped. |
| `.checkName(s)`, `.checkUsername(s)`, `.checkDomain(s)` | A `Finding` (label `"name"`, `"username"`, `"domain"`) or `null`. `checkDomain` takes a host name or a URL. |
| `.nameDetail(s)`, `.usernameDetail(s)`, `.domainDetail(s)` | The same as a `Detail` with a `score`, or `null`. |
| `.maxTypoDistance(n)`, `.affixes(words)`, `.allow(names)`, `.identical(on = true)` | A new list with that setting. |
| `.size`, `.len()`, `.isEmpty()` | Number of entries; whether there are none. |
| `Protected.DEFAULT_AFFIXES` | The words looked for around a protected name. |
| `Detail` | `{ protected, label, score, confidence, reasons }` with `mainReason()` and `toFinding()`. |
| `REASON_CODES` | Every reason code, strongest evidence first. |
| `registrableDomain(hostOrUrl)` | The public suffix plus one label: `"acme.co.uk"` for `"https://login.acme.co.uk/x"`, punycode decoded; `null` for an IP address, a bare word or a public suffix. |
| `PUBLIC_SUFFIX_LIST_VERSION` | The snapshot of the bundled list, `"2026-12-08_20-45-04_UTC"`. |
| `impersonates(name, protectedNames, { identical, maxDistance, affixes })` | The older one-call check: `{ protected, kind }` when `name` passes for one of the protected names, else `null`. `kind` is `"identical"`, `"confusable"`, `"separator"`, `"affix"` or `"typo"`. No reasons, no domains, time in proportion to the list. |
| `skeleton(s)` | The UTS #39 skeleton of `s`, for comparison only. |
| `isConfusable(a, b, { ignoreCase })` | `true` when `a` and `b` share a skeleton. Identical strings count; check `a !== b` for imitations. |
| `scripts(s)` | A `Set` of the scripts used, ignoring digits, punctuation and marks. |
| `mixedScript(s)` | `true` when the UTS #39 resolved script set is empty. Japanese and Korean script combinations are allowed. |
| `wholeScriptConfusables(s)` | A `Set` of other scripts in which every letter of `s` has a look-alike. |
| `isLookalikeDomain(a, b)` | `true` when two different host names have the same skeleton. |
| `skeletonDistance(a, b)` | Edit distance between the two skeletons (swaps of adjacent letters count as one). |
| `DEFAULT_AFFIXES` | The words `impersonates` ignores around a name ("support", "official", "admin", ...). |
| `UNICODE_VERSION` | The version of the bundled Unicode data. |

Names are the Rust and Python ones in camelCase (`check_name` is `checkName`,
`is_confusable` is `isConfusable`, `max_distance` is `maxDistance`).

The building blocks on their own:

```js
import { impersonates, isConfusable, isLookalikeDomain, mixedScript, scripts } from "targa-lookalike";

const admins = ["binance", "Pavel Durov"];
impersonates("binance_support", admins); // { protected: 'binance', kind: 'affix' }
impersonates("b1nance", admins);         // { protected: 'binance', kind: 'confusable' }
impersonates("alice", admins);           // null

isConfusable("Pаvel", "Pavel");                       // true (Cyrillic "а")
mixedScript("Pаvel");                                 // true
scripts("Pаvel");                                     // Set { 'Latin', 'Cyrillic' }
isLookalikeDomain("telegrarn.org", "telegram.org");   // true: "rn" reads as "m"
isLookalikeDomain("xn--pypal-4ve.com", "paypal.com"); // true (punycode)
```

## Example: new members of a chat group

Scammers join a group with a name that copies an admin, then message members
privately. Build the list once from your admins and brand, and check each new
member. The checks are plain function calls, so this works the same on any
platform or framework; here with [grammY](https://grammy.dev):

```js
import { Bot } from "grammy";
import { Protected } from "targa-lookalike";

const bot = new Bot(process.env.BOT_TOKEN);

bot.on("message:new_chat_members", async (ctx) => {
  const admins = await ctx.getChatAdministrators();
  const adminIds = new Set(admins.map((a) => a.user.id));
  const names = admins.flatMap((a) => [
    a.user.username ?? "",
    [a.user.first_name, a.user.last_name].filter(Boolean).join(" "),
  ]);
  // A different account with the very same display name is a copy too.
  const list = new Protected([...names, "Acme", "acme.com"], { identical: true });

  for (const member of ctx.message.new_chat_members) {
    if (adminIds.has(member.id)) continue; // a real admin
    const displayName = [member.first_name, member.last_name].filter(Boolean).join(" ");
    const finding = list.checkUsername(member.username ?? "") ?? list.checkName(displayName);
    if (finding?.confidence === "high") await ctx.banChatMember(member.id);
    else if (finding) console.log("review", member.id, finding.value, finding.reasons[0].detail);
  }
});

bot.start();
```

The list compares strings and does not know who owns a name: skip your real
staff's accounts by account id (as above) or put their handles in `allow`.

## Limits

- It compares strings. It is not a spam filter, a phishing detector or a
  moderation system, and it does not know which names or domains are real.
  You supply the names to protect and decide what to do with a finding.
- A brand's own second domain ("microsoftonline.com" beside "microsoft.com")
  is a combined domain to the check. Put it in the list or in `allow`.
- Added words are found from a list. "Pavel Durov CEO Telegram" is not a
  finding unless "telegram" is an affix; pass your own list with `affixes`.
- Only the registrable name and whole subdomain labels are compared. A
  look-alike with words in a subdomain ("paypa1-login.example.net") is not
  found.
- Look-alikes made from pictures, emoji, translation or transliteration
  ("Павел" for "Pavel") are out of scope.
- A skeleton is for comparison, never for display.
- The UTS #39 functions follow `confusables.txt` exactly and add no mappings
  of their own. Some pairs people consider look-alikes are not in it: the
  digit `0` matches capital `O` but not lowercase `o`, so
  `isConfusable("g00gle", "google")` is `false`. The protected list and
  `impersonates` are looser on purpose: they read digits as the letters they
  stand for, and the protected list adds "vv"/"w" and "cl"/"d".
- `mixedScript` flags whole words from two scripts too ("Telegram Телеграм");
  split on spaces first if you want to check word by word.
- `wholeScriptConfusables` is a per-letter approximation: it says another
  script *could* imitate the string, not that a real word exists there.
- `skeletonDistance` has no built-in threshold. Short names collide with
  ordinary words quickly, so pick a cut-off that fits your data.
- Unicode normalization (NFD) comes from your JavaScript engine, so a
  character added in a newer Unicode version than the engine knows is left
  as it is. A string with a lone surrogate (half of a UTF-16 pair) is read
  with U+FFFD in its place, as it would be converted to UTF-8.

### Input limits and running time

Every function returns on any input and none throws on odd text (the options
throw a `TypeError` on values of the wrong type).

- `new Protected(names)` takes time and memory in proportion to the total
  length of the list. Entries longer than 128 characters are skipped. With
  typos on, each entry of five letters or more also stores one hash per
  letter (per pair of letters, for entries of ten or more with
  `maxTypoDistance: 2`): about 12 bytes each.
- `checkName` and `checkUsername` cut the candidate at 128 characters and its
  comparison keys at 512. Identical, look-alike, separator and added-word
  matches are hash look-ups, so their cost does not depend on the length of
  the list. Typos are found through the stored hashes for keys of at most 64
  characters, with at most 64 entries compared letter by letter per look-up
  and at most 9 look-ups per reading of the candidate.
- `checkDomain` and `registrableDomain` read at most the first 4,096
  characters of the input and accept hosts of at most 255.
- The tests include inputs built to be slow (200,000 characters of digits,
  affixes, invisible characters, spaces, lone surrogates) and a list of 60,000
  entries, each with a time bound.
- `skeleton`, `isConfusable`, the script functions and `isLookalikeDomain`
  take time in proportion to the input. `skeletonDistance` and `impersonates`
  with `maxDistance` take time in proportion to the product of the lengths:
  cap the length of untrusted input before you call those two.

## Alternatives

- [`unhomoglyph`](https://www.npmjs.com/package/unhomoglyph): one function
  that returns the confusables skeleton of a string. Small and enough when
  all you need is to compare two nicknames; its data is from Unicode 13.
- [`unicode-confusables`](https://www.npmjs.com/package/unicode-confusables):
  reports which characters in a string are confusable and with what. A good
  fit when you want to explain a single string rather than compare two; its
  data is from Unicode 10.
- [`decancer`](https://www.npmjs.com/package/decancer): cleans a string into
  plain readable text (homoglyphs, leetspeak, diacritics), with a Rust core
  shipped as native binaries. Choose it when you want the cleaned text
  itself, for example to run a word filter.
- This library starts from a list of names you protect and answers one
  question per candidate: which entry does it copy, how closely, and why. It
  explains each finding, judges domains by registrable domain with the
  Public Suffix List, and carries rules and test files against false alarms
  on honest names. It does not clean or rewrite text.

## Data

The package bundles two sets of data as JavaScript modules, so browsers need
no file access.

**Unicode 18.0.0.** `src/data.js` is generated from the Unicode Character
Database and UTS #39: `confusables.txt`, `Scripts.txt`,
`ScriptExtensions.txt`, `CaseFolding.txt`, and properties derived from
`PropertyValueAliases.txt`, `DerivedCoreProperties.txt` and `UnicodeData.txt`
(combining marks, letters and numbers, combining classes). The data is
© Unicode, Inc. and used under the Unicode License v3, included in
[LICENSE-UNICODE](LICENSE-UNICODE).

**The Public Suffix List**, snapshot **2026-12-08** (`PUBLIC_SUFFIX_LIST_VERSION`),
the same file the Rust crate keeps. `src/psl.js` holds its rules (wildcard
and exception rules, internationalized suffixes and the private section)
packed as a trie of labels.

To refresh both after a new Unicode release or suffix list:

```sh
node scripts/build-data.mjs 18.0.0 --psl ../targa-lookalike-rs/data/public_suffix_list.dat
npm test
```

`test/vectors.json` holds answers of the building blocks recorded from the
Python package (`python scripts/make-vectors.py`). `test/protected-vectors.json`
holds 20,643 checks and 4,766 `registrableDomain` answers recorded from the
Rust crate (`scripts/rust-dump`, run with `cargo run --release -- <path to
targa-lookalike-rs>`); `test/data/innocent.json` and `test/data/lookalikes.json` come
from the shared Targa test data (`targa-testdata`), the same files the Rust crate
replays. Regenerate them when the Rust crate changes.

## Development

```sh
npm install
npm test
```

## License

MIT, see [LICENSE](LICENSE). Unicode data under the Unicode License v3, see
[LICENSE-UNICODE](LICENSE-UNICODE). The Public Suffix List data in
`src/psl.js` is subject to the Mozilla Public License 2.0
(https://mozilla.org/MPL/2.0/); the notice is at the top of the file, and the
list's source is https://publicsuffix.org/list/public_suffix_list.dat.

Built and used by [Targa](https://targa.dev)
