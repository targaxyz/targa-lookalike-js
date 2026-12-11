# targa-lookalike (JavaScript)

[![Tests](https://github.com/targaxyz/targa-lookalike-js/actions/workflows/test.yml/badge.svg)](https://github.com/targaxyz/targa-lookalike-js/actions/workflows/test.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

Detect fake admins, copycat usernames and look-alike domains in JavaScript and TypeScript.

A fake admin called "Pаvel" (with a Cyrillic "а") or a link to "telegrarn.org"
reads the same as the real thing to a person. This library tells you when two
strings can pass for each other, using the public data and methods of
[Unicode Technical Standard #39](https://www.unicode.org/reports/tr39/)
(Unicode Security Mechanisms):

- **Impersonation check**: does a username or display name copy one of the
  names you protect? Catches look-alike letters, added separators, and words
  like "support" or "official" around the name.
- **Confusable skeletons**: strings that look alike share a skeleton.
- **Script detection**: which scripts (Latin, Cyrillic, Greek, ...) a string uses.
- **Mixed-script check**: a single name mixing scripts that are not normally
  written together.
- **Whole-script confusables**: a word written entirely in one script that can
  pass for another, such as an all-Cyrillic "аре".
- **Domain comparison**: two different hosts that look the same, punycode included.

Zero dependencies, ES modules, TypeScript types included, Unicode data bundled.
Runs in Node.js 18+, Deno, Bun and browsers. It is the JavaScript port of the
Python package [`targa-lookalike`](https://github.com/targaxyz/targa-lookalike-py)
and gives the same answers: the tests replay 8,000 results recorded from the
Python version.

## Install

```sh
npm install targa-lookalike
```

It is on npm as [`targa-lookalike`](https://www.npmjs.com/package/targa-lookalike) and works with pnpm, yarn, Bun and Deno (`npm:targa-lookalike`).

## Example

```js
import { impersonates, isConfusable, isLookalikeDomain, mixedScript, scripts } from "targa-lookalike";

// Is this new member copying an admin or your brand?
const admins = ["binance", "Pavel Durov"];
impersonates("binance_support", admins); // { protected: 'binance', kind: 'affix' }
impersonates("b1nance", admins);         // { protected: 'binance', kind: 'confusable' }
impersonates("Pаvel Durov", admins);     // { protected: 'Pavel Durov', kind: 'confusable' }
impersonates("alice", admins);           // null

isConfusable("Pаvel", "Pavel");                      // true (Cyrillic "а")
mixedScript("Pаvel");                                // true
scripts("Pаvel");                                    // Set { 'Latin', 'Cyrillic' }
isLookalikeDomain("telegrarn.org", "telegram.org");  // true: "rn" reads as "m"
isLookalikeDomain("xn--pypal-4ve.com", "paypal.com"); // true (punycode)
isLookalikeDomain("paypaI.com", "paypal.com");        // true (capital i)
```

## API

| Function | What it returns |
|---|---|
| `impersonates(name, protectedNames, { identical, maxDistance, affixes })` | `{ protected, kind }` when `name` passes for one of the protected names, else `null`. `kind` is `"identical"`, `"confusable"`, `"separator"`, `"affix"` or `"typo"`. |
| `skeleton(s)` | The UTS #39 skeleton of `s`, for comparison only. |
| `isConfusable(a, b, { ignoreCase })` | `true` when `a` and `b` share a skeleton. Identical strings count; check `a !== b` for imitations. |
| `scripts(s)` | A `Set` of the scripts used, ignoring digits, punctuation and marks. |
| `mixedScript(s)` | `true` when the UTS #39 resolved script set is empty. Japanese and Korean script combinations are allowed. |
| `wholeScriptConfusables(s)` | A `Set` of other scripts in which every letter of `s` has a look-alike. |
| `isLookalikeDomain(a, b)` | `true` when two different host names have the same skeleton. |
| `skeletonDistance(a, b)` | Edit distance between the two skeletons (swaps of adjacent letters count as one). |
| `DEFAULT_AFFIXES` | The words `impersonates` ignores around a name ("support", "official", "admin", ...). |
| `UNICODE_VERSION` | The version of the bundled Unicode data. |

Names are the Python ones in camelCase (`is_confusable` is `isConfusable`,
`max_distance` is `maxDistance`).

## Catching fake admins in a Telegram bot

Scammers join a group with a name that copies an admin, then message members
privately. Check each new member against your admins' usernames and display
names. With [grammY](https://grammy.dev):

```js
import { Bot } from "grammy";
import { impersonates } from "targa-lookalike";

const bot = new Bot(process.env.BOT_TOKEN);

bot.on("message:new_chat_members", async (ctx) => {
  const admins = await ctx.getChatAdministrators();
  const adminIds = new Set(admins.map((a) => a.user.id));
  const usernames = admins.map((a) => a.user.username).filter(Boolean);
  const names = admins.map((a) => [a.user.first_name, a.user.last_name].filter(Boolean).join(" "));

  for (const member of ctx.message.new_chat_members) {
    if (adminIds.has(member.id)) continue; // a real admin
    const displayName = [member.first_name, member.last_name].filter(Boolean).join(" ");
    const match =
      impersonates(member.username ?? "", usernames) ??
      // a different account with the very same display name is a copy too
      impersonates(displayName, names, { identical: true });
    if (match) await ctx.banChatMember(member.id);
  }
});

bot.start();
```

The check itself is one function call, so it works the same in Telegraf or any
other framework. `impersonates` reports typos ("binnance") only when you pass
`maxDistance: 1` or more, because short names collide with ordinary words.

## Limits

- It compares strings. It is not a spam filter, a phishing detector or a
  moderation system, and it does not know which names or domains are real.
  You supply the names to protect and decide what to do with a match.
- A skeleton is for comparison, never for display.
- The UTS #39 functions follow `confusables.txt` exactly and add no mappings
  of their own. Some pairs people consider look-alikes are not in it: the
  digit `0` matches capital `O` but not lowercase `o`, so
  `isConfusable("g00gle", "google")` is `false`. `impersonates` is looser on
  purpose: it ignores case and treats `1`, `l` and `I` as one letter.
- `impersonates` does not know who owns a name. Compare account ids before
  you act on a match, or your real admins will match themselves.
- `mixedScript` flags whole words from two scripts too ("Telegram Телеграм");
  split on spaces first if you want to check word by word.
- `wholeScriptConfusables` is a per-letter approximation: it says another
  script *could* imitate the string, not that a real word exists there.
- `skeletonDistance` has no built-in threshold. Short names collide with
  ordinary words quickly, so pick a cut-off that fits your data.
- Unicode normalization (NFD) comes from your JavaScript engine, so a
  character added in a newer Unicode version than the engine knows is left
  as it is.
- Look-alikes made from pictures, emoji or a different spelling of a name are
  out of scope.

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
- This library: no dependencies or binaries, current Unicode data, compares
  two strings, and adds scripts, domains and the impersonation check for
  usernames and display names.

## Unicode data

`src/data.js` is generated from the Unicode Character Database and UTS #39,
**Unicode version 18.0.0**: `confusables.txt`, `Scripts.txt`,
`ScriptExtensions.txt`, `CaseFolding.txt`, and two properties derived from
`PropertyValueAliases.txt` and `DerivedCoreProperties.txt`. The data is
© Unicode, Inc. and used under the Unicode License v3, included in
[LICENSE-UNICODE](LICENSE-UNICODE).

To refresh it after a new Unicode release:

```sh
node scripts/build-data.mjs          # or: node scripts/build-data.mjs 18.0.0
npm test
```

`test/vectors.json` holds answers recorded from the Python package
(`python scripts/make-vectors.py`); regenerate it when either port changes.

## Development

```sh
npm test
```

## License

MIT, see [LICENSE](LICENSE). Unicode data under the Unicode License v3, see
[LICENSE-UNICODE](LICENSE-UNICODE).

Made by [Targa](https://targa.dev), the Telegram anti-spam bot that protects whole groups.
