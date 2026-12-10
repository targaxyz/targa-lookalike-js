#!/usr/bin/env python3
"""Write test/vectors.json: answers from the Python package for a fixed corpus.

The JavaScript tests replay every entry, so the two ports cannot drift apart.

    pip install targa-lookalike
    python scripts/make-vectors.py
"""

from __future__ import annotations

import json
import random
from pathlib import Path

import targa_lookalike as tl

rng = random.Random(39)

NAMES = [
    "binance", "Pavel Durov", "@targa_admin", "telegram", "paypal", "google", "GOOGLE", "Pavel",
    "Привет", "Ελληνικά", "東京タワー", "ひらがなとカタカナと漢字", "한국어 漢字", "Telegram Телеграм",
    "аре", "scope", "123 !?", "", "@", "alice", "support", "Straße", "STRASSE", "İstanbul",
    "coinbase", "MetaMask", "Trust Wallet", "notcoin", "ton_foundation", "Ledger", "wallet",
    "عربي", "עברית", "ไทย", "हिन्दी", "Ａｄｍｉｎ", "ⓐⓓⓜⓘⓝ", "𝐚𝐝𝐦𝐢𝐧", "o", "l", "I1l",
]
# Look-alikes for single letters, all long-standing characters.
SWAPS = {
    "a": ["а", "ɑ", "ａ"], "e": ["е", "ｅ"], "o": ["о", "ο", "0", "ｏ"], "c": ["с", "ϲ"],
    "p": ["р", "ρ"], "i": ["і", "1", "l", "I"], "l": ["1", "I", "ӏ"], "m": ["rn"],
    "n": ["ո"], "s": ["ѕ", "5"], "x": ["х"], "y": ["у"], "b": ["Ь", "6"], "g": ["ɡ", "9"],
    "t": ["т", "7"], "d": ["ԁ"], "h": ["һ"], "w": ["vv", "ԝ"], "A": ["А", "Α"], "P": ["Р", "Ρ"],
    "T": ["Т", "Τ"], "B": ["В", "Β"], "M": ["М", "Μ"], "D": ["Ꭰ"],
}
SEPS = ["_", ".", " ", "-", "​", "­", "·", "__"]
AFFIXES = ["support", "official", "admin", "team", "real", "the", "help", "bot", "24", "2024", "vip", "x"]
HOSTS = [
    "telegram.org", "paypal.com", "google.com", "t.me", "binance.com", "example.com", "example.net",
    "ton.org", "xn--pypal-4ve.com", "xn--80ak6aa92e.com", "xn--!!!.com", "xn--.com", "xn---.com",
    "TELEGRAM.org.", " telegram.org ", "münchen.de", "xn--mnchen-3ya.de", "a.b.c.example.com",
]


def swap(s: str, n: int) -> str:
    chars = list(s)
    spots = [i for i, ch in enumerate(chars) if ch in SWAPS]
    for i in rng.sample(spots, min(n, len(spots))):
        chars[i] = rng.choice(SWAPS[chars[i]])
    return "".join(chars)


def variants(s: str) -> list[str]:
    out = [s, s.upper(), s.lower(), s.title(), swap(s, 1), swap(s, 2), swap(s, 9)]
    if len(s) > 2:
        i = rng.randrange(1, len(s))
        out += [s[:i] + rng.choice(SEPS) + s[i:], rng.choice(SEPS).join(s), s[:i] + s[i + 1:], s[:i] + s[i - 1] + s[i:]]
        j = rng.randrange(len(s) - 1)
        out.append(s[:j] + s[j + 1] + s[j] + s[j + 2:])
    a, b = rng.choice(AFFIXES), rng.choice(AFFIXES)
    sep = rng.choice(SEPS)
    out += [f"{s}{sep}{a}", f"{a}{sep}{s}", f"{a}{sep}{swap(s, 1)}{sep}{b}", f"{s}{a}{b}", f"  @{s} "]
    return out


strings: list[str] = []
for name in NAMES:
    for v in variants(name):
        if v not in strings:
            strings.append(v)
# Long runs of affixes around a name (cores are kept as positions, not listed).
strings += ["thebotceomod" * 20 + "binance" + "modthe" * 20, "real_the_support_binnance_official_team_24", "botbotbotbot" * 30]

single = [
    {
        "s": s,
        "skeleton": tl.skeleton(s),
        "scripts": sorted(tl.scripts(s)),
        "mixed": tl.mixed_script(s),
        "whole": sorted(tl.whole_script_confusables(s)),
    }
    for s in strings
]

pairs = []
for _ in range(600):
    a, b = rng.choice(strings), rng.choice(strings)
    if rng.random() < 0.6:  # mostly related pairs
        b = rng.choice(variants(a))
    pairs.append(
        {
            "a": a,
            "b": b,
            "confusable": tl.is_confusable(a, b),
            "confusable_ignore_case": tl.is_confusable(a, b, ignore_case=True),
            "distance": tl.skeleton_distance(a, b),
        }
    )

domains = []
hosts = HOSTS + [swap(h, 1) for h in HOSTS[:8]] + [swap(h, 2) for h in HOSTS[:8]]
hosts += [h.encode("idna").decode("ascii") for h in ["pаypal.com", "tеlеgram.org", "gооgle.com", "bіnance.com"]]
hosts += ["paypaI.com", "PayPaI.com", "PAYPAL.COM", "teIegram.org", "telegrarn\u3002org", "telegram\uff0eorg", "XN--PYPAL-4VE\uff61COM", "TEIEGRAM.ORG", "teIegraM.org", "GOOGIE.COM"]
for a in hosts:
    for b in hosts:
        domains.append({"a": a, "b": b, "lookalike": tl.is_lookalike_domain(a, b)})

PROTECTED = [
    ["binance", "Pavel Durov", "@targa_admin"],
    ["telegram", "paypal", "google"],
    ["binanse", "binance"],
    ["MetaMask", "Trust Wallet", "Ledger", "coinbase", "wallet"],
    ["Привет", "東京タワー", "Straße", "İstanbul", "", "@"],
]
OPTIONS = [{}, {"identical": True}, {"max_distance": 1}, {"max_distance": 2, "identical": True}, {"affixes": ["vip", "x"]}, {"affixes": []}]
impersonation = []  # rows of [string index, protected set index, option set index, match]
for si, s in enumerate(strings):
    for pi, protected in enumerate(PROTECTED):
        for oi in rng.sample(range(len(OPTIONS)), 2):
            m = tl.impersonates(s, protected, **OPTIONS[oi])
            impersonation.append([si, pi, oi, None if m is None else [m.protected, m.kind]])

out = {
    "python_package": tl.__version__,
    "unicode": tl.UNICODE_VERSION,
    "default_affixes": sorted(tl.DEFAULT_AFFIXES),
    "protected_sets": PROTECTED,
    "option_sets": OPTIONS,
    "single": single,
    "pairs": pairs,
    "domains": domains,
    "impersonation": impersonation,
}
path = Path(__file__).resolve().parent.parent / "test" / "vectors.json"
path.write_text(json.dumps(out, ensure_ascii=True, separators=(",", ":")) + "\n", encoding="utf-8")
print(f"wrote {path}: {len(single)} strings, {len(pairs)} pairs, {len(domains)} domain pairs, {len(impersonation)} impersonation checks")
