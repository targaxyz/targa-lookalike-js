//! Records what the Rust crate targa-lookalike 0.3.0 answers for the
//! protected list, so the JavaScript port can replay it.
//!
//!   cd scripts/rust-dump
//!   cargo run --release -- ../../../targa-lookalike-rs > ../../test/protected-vectors.json

use serde_json::{json, Value};
use targa_lookalike::{registrable_domain, Detail, Protected};

#[derive(Clone)]
struct Spec {
    names: Vec<String>,
    typos: Option<usize>,
    affixes: Option<Vec<String>>,
    allow: Option<Vec<String>>,
    identical: Option<bool>,
}

impl Spec {
    fn new<S: AsRef<str>>(names: &[S]) -> Self {
        Spec {
            names: names.iter().map(|s| s.as_ref().to_owned()).collect(),
            typos: None,
            affixes: None,
            allow: None,
            identical: None,
        }
    }
    fn typos(mut self, n: usize) -> Self {
        self.typos = Some(n);
        self
    }
    fn affixes(mut self, w: &[&str]) -> Self {
        self.affixes = Some(w.iter().map(|s| s.to_string()).collect());
        self
    }
    fn allow(mut self, w: &[&str]) -> Self {
        self.allow = Some(w.iter().map(|s| s.to_string()).collect());
        self
    }
    fn identical(mut self, b: bool) -> Self {
        self.identical = Some(b);
        self
    }
    fn build(&self) -> Protected {
        let mut list = Protected::new(&self.names);
        if let Some(n) = self.typos {
            list = list.max_typo_distance(n);
        }
        if let Some(a) = &self.affixes {
            list = list.affixes(a);
        }
        if let Some(a) = &self.allow {
            list = list.allow(a);
        }
        if let Some(b) = self.identical {
            list = list.identical(b);
        }
        list
    }
    fn json(&self) -> Value {
        let mut options = serde_json::Map::new();
        if let Some(n) = self.typos {
            options.insert("maxTypoDistance".into(), json!(n));
        }
        if let Some(a) = &self.affixes {
            options.insert("affixes".into(), json!(a));
        }
        if let Some(a) = &self.allow {
            options.insert("allow".into(), json!(a));
        }
        if let Some(b) = self.identical {
            options.insert("identical".into(), json!(b));
        }
        json!({ "names": self.names, "options": options })
    }
}

struct Out {
    lists: Vec<Value>,
    cases: Vec<Value>,
    registrable: Vec<Value>,
    seen_hosts: std::collections::HashSet<String>,
}

const MODES: [&str; 3] = ["name", "username", "domain"];

impl Out {
    fn run(&mut self, spec: &Spec, candidates: &[String], modes: &[&str]) {
        let list = spec.build();
        let id = self.lists.len();
        self.lists.push(spec.json());
        for c in candidates {
            for &mode in modes {
                let detail: Option<Detail> = match mode {
                    "name" => list.name_detail(c),
                    "username" => list.username_detail(c),
                    _ => list.domain_detail(c),
                };
                let finding = match mode {
                    "name" => list.check_name(c),
                    "username" => list.check_username(c),
                    _ => list.check_domain(c),
                };
                assert_eq!(detail.as_ref().map(|d| d.to_finding()), finding);
                let row = match detail {
                    None => json!([id, mode, c]),
                    Some(d) => json!([id, mode, c, d.to_finding(), d.score.to_string().parse::<f64>().unwrap()]),
                };
                self.cases.push(row);
                if mode == "domain" {
                    self.host(c);
                }
            }
        }
    }
    fn host(&mut self, c: &str) {
        if self.seen_hosts.insert(c.to_owned()) {
            self.registrable.push(json!([c, registrable_domain(c)]));
        }
    }
}

fn s(items: &[&str]) -> Vec<String> {
    items.iter().map(|s| s.to_string()).collect()
}

fn main() {
    let dir = std::env::args().nth(1).expect("rust crate dir");
    let mut out = Out {
        lists: Vec::new(),
        cases: Vec::new(),
        registrable: Vec::new(),
        seen_hosts: Default::default(),
    };

    // The two corpora: each row alone with the default settings, all modes.
    let mut all_protected: Vec<String> = Vec::new();
    let mut all_candidates: Vec<String> = Vec::new();
    let mut counts = serde_json::Map::new();
    for file in ["lookalikes.json", "innocent.json"] {
        let text = std::fs::read_to_string(format!("{dir}/tests/{file}")).unwrap();
        let json: Value = serde_json::from_str(&text).unwrap();
        let rows = json["pairs"].as_array().unwrap();
        counts.insert(file.into(), json!(rows.len()));
        for row in rows {
            let p = row["protected"].as_str().unwrap().to_owned();
            let c = row["candidate"].as_str().unwrap().to_owned();
            out.run(&Spec::new(&[p.clone()]), &[c.clone()], &MODES);
            if !all_protected.contains(&p) {
                all_protected.push(p);
            }
            if !all_candidates.contains(&c) {
                all_candidates.push(c);
            }
        }
    }
    // Every protected entry of both corpora in one list, against every candidate.
    out.run(&Spec::new(&all_protected), &all_candidates, &MODES);
    out.run(
        &Spec::new(&all_protected).identical(true).typos(2),
        &all_candidates,
        &MODES,
    );

    // The cases of tests/protected.rs and the documentation examples.
    let groups: Vec<(Spec, Vec<String>)> = vec![
        (
            Spec::new(&["Pavel Durov", "binance", "acme.com"]),
            s(&[
                "Pаvel Durov Support", "b1nance_", "acme-login.net", "Pаvel Durov", "@b1nance_support",
                "b1nance_support", "https://acme-careers.net/apply", "acme.com.evil.example", "Pavel Petrov",
                "careers.acme.com",
            ]),
        ),
        (
            Spec::new(&["Pavel Durov"]),
            s(&[
                "Pаvеl Durov", "Pa\u{200b}vel Durov", "Pave1 Durov", "PaveI Durov",
                "Pavel Durov Official Support", "Pavel Duorv", "P.a.v.e.l D.u.r.o.v", "Pavle Durow",
                "pavel durov", "Pаvel Durov Support Team 24",
            ]),
        ),
        (Spec::new(&["Pavel Durov"]).typos(2), s(&["Pavle Durow", "Pavle Durov"])),
        (Spec::new(&["Pavel Durov"]).identical(true), s(&["pavel durov", "PAVEL DUROV"])),
        (Spec::new(&["binance"]), s(&["b.i.n.a.n.c.e", "b1nance", "te1egram", "binance_vip"])),
        (Spec::new(&["telegram.org"]), s(&["telegrarn.org", "telegrram.org"])),
        (Spec::new(&["telegram.org"]).typos(0), s(&["telegrram.org"])),
        (Spec::new(&["telegram"]), s(&["te1egram"])),
        (
            Spec::new(&["binance", "Binance Support", "binance.com"]),
            s(&["binance support", "Binance Support Team", "binance_team"]),
        ),
        (
            Spec::new(&["binance", "BINANCE", "", "  ", "@", &"x".repeat(500)]),
            s(&["b1nance", &"x".repeat(500)]),
        ),
        (
            Spec::new(&["binance", "Pavel Durov"]),
            s(&["Pavel Durov", "@BINANCE", "binanse", "binansse", "PavelDurov", "binance_support"]),
        ),
        (
            Spec::new(&["binance", "Pavel Durov"]).identical(true).typos(0).affixes(&["vip"]),
            s(&["PAVEL DUROV", "binanse", "binance_support", "binance_vip", "PavelDurov"]),
        ),
        (
            Spec::new(&["binance", "Pavel Durov"]).typos(9),
            s(&["Pavle Durow", "binnansse"]),
        ),
        (
            Spec::new(&["binance", "Pavel Durov"]).allow(&["Binance_Support", "@binance24"]),
            s(&["binance_support", "BINANCE24", "binance_supp0rt", "binance25"]),
        ),
        (
            Spec::new(&["Anna", "Li", "joe", "Alex"]),
            s(&[
                "Anna Support", "anna_", "Anna24", "j0e", "Alex Official", "Li 2", "Ana", "Аnna", "Anno",
                "Alexx",
            ]),
        ),
        (
            Spec::new(&["Ian", "paypal", "Bill Gates"]),
            s(&["Lan", "LAN", "lan", "paypaI", "paypa1", "PAYPA1", "BiII Gates", "B1ll Gates", "BlLL GATES"]),
        ),
        (
            Spec::new(&["Pavel Durov", "علیرضا"]),
            s(&["Pavel Durov 👨\u{200d}💻\u{fe0f}", "علی\u{200c}رضا", "Pavel Du\u{200c}rov"]),
        ),
        (
            Spec::new(&["acme.co.uk", "https://www.example.org/about", "hr@example.net"]),
            s(&[
                "acme.co.uk", "jobs.eu.acme.co.uk", "HTTPS://Example.ORG:443/x?y#z", "mail.example.net",
                "acme.ltd.uk", "acme.co.uk.example.com", "example-careers.com", "", "acme", "10.0.0.1",
                "http://[2001:db8::1]/", "a b.com", "...", "@",
            ]),
        ),
        (
            Spec::new(&["Binance", "Pavel Durov"]),
            s(&["binance.com", "binance.io", "pavel-durov.com", "b1nance.com", "binance-airdrop.com"]),
        ),
        (Spec::new(&["john.smith"]), s(&["john.smith"])),
        (
            Spec::new(&["paypal.com", "bücher.de"]),
            s(&["xn--pypal-4ve.com", "pаypal.com", "XN--PYPAL-4VE.COM", "xn--bcher-kva.de", "BÜCHER.de", "bucher.de"]),
        ),
        (
            Spec::new(&["Pavel Durov", "acme.com"]),
            s(&[
                "Pаvel Durov", "Pave1 Durov", "Pavel Durov Support", "Pave1 Durov Support", "Pavel Durrov",
                "Pavel Durrov Support", "acme.cm", "acme-login.com", "acme-anything.com",
                "Pavel Durov Support Team Official 24",
            ]),
        ),
        (Spec::new(&["Pavel Durov", "@durov", "telegram.org"]), s(&["durov_support"])),
        (Spec::new(&["binance"]).affixes(&["vip"]), s(&["binance_vip", "binance_support"])),
        (
            Spec::new(&["binance", "binance.com"]),
            s(&["binance_support", "binance.us"]),
        ),
        (
            Spec::new(&["binance", "binance.com"]).allow(&["@Binance_Support", "binance.us"]),
            s(&["binance_support", "www.binance.us", "binance_supp0rt"]),
        ),
        (
            Spec::new(&["admin", "telegram", "pavel_durov"]),
            s(&["adm1n", "telegrarn", "p.a.v.e.l.d.u.r.o.v", "telegrram", "telegram", "alice"]),
        ),
        (
            Spec::new(&["acme.com", "paypal.com"]),
            s(&[
                "xn--pypal-4ve.com", "paypa1.com", "paypall.com", "acmejobs.net", "acme.cm", "acme.de",
                "http://acme.com.evil.example/x", "https://acme.com@evil.example/", "https://shop.acme.com/cart",
                "macmeyer-demo.com",
            ]),
        ),
        (
            Spec::new(&["Pavel Durov", "Acme Corp"]),
            s(&["Pavel Durov Support", "Acme\u{200b} Corp", "Pavel Durov", "Paul Durand"]),
        ),
        (
            Spec::new(&["binance", "binance.com"])
                .typos(2)
                .affixes(&["support", "vip"])
                .allow(&["@Binance_Support", "binance.us"])
                .identical(true),
            s(&["binance_support", "binance_vip", "www.binance.us", "BINANCE"]),
        ),
        (Spec::new(&["acme.com"]), s(&["acme-login.net"])),
        // The profile scanner's use: a support name and a domain.
        (
            Spec::new(&["Example Support", "example.com"]),
            s(&[
                "Example  Support", "Examp1e Support", "example-support", "examp1e.com", "example.com.evil.example",
                "https://example.com@evil.example/x", "support@examp1e.com", "examp1e_support",
            ]),
        ),
    ];
    for (spec, candidates) in &groups {
        out.run(spec, candidates, &MODES);
    }

    // The odd inputs of tests/robustness.rs.
    let odd: Vec<String> = s(&[
        "", " ", "@", "@@@@", ".", "...", "a.", ".a", "xn--", "xn--.com", "xn--a.xn--b.xn--c", "XN--\u{e9}.com",
        "xn--99999999999999999999999999999999999999999999999999.com", "xn--099ba.com", "\0", "\0.com",
        "\u{10ffff}", "\u{200b}\u{200b}", "\u{200d}", "\u{301}\u{301}\u{301}", "a\u{301}\u{301}\u{301}\u{fe0f}",
        "\u{fdfa}", "\u{fdfa}.\u{fdfa}", "ǅ\u{130}ß\u{1e9e}ﬃ", "\u{3002}\u{ff0e}\u{ff61}", "0123456789", "1",
        "l", "I", "rn", "cl", "vv", "rnrnrnrn", "-", "--", "a-", "-a-", "a--b.com", "://", "http://",
        "http://@", "http://@/", "http://a@b@c.com:99999999999999999999/", "http://[", "[::1]", "1.2.3.4",
        "a.b.c.d.e.f.g.h.i.j.k.l.m.n.o.p.com", "com", "co.uk", "*.ck", "!www.ck", "www.ck", "github.io",
        "a b.com", "a\tb", "\u{202e}moc.elpmaxe", "👨\u{200d}👩\u{200d}👧", "李⼩龙", "अमित", "علی\u{200c}رضا",
    ]);
    let odd_refs: Vec<&str> = odd.iter().map(String::as_str).collect();
    let brands = Spec::new(&["binance", "Pavel Durov", "acme.com", "amazon.co.uk", "例子.中国"])
        .identical(true)
        .typos(2);
    let odd_lists = [
        Spec::new(&odd),
        Spec::new(&odd).identical(true).typos(2).affixes(&odd_refs).allow(&odd_refs),
        brands.clone(),
        Spec::new(&Vec::<String>::new()),
        Spec::new(&["a"]).affixes(&[]).typos(0),
    ];
    for spec in &odd_lists {
        out.run(spec, &odd, &MODES);
    }
    let mut glued = Vec::new();
    let mut dotted = Vec::new();
    for a in &odd {
        for b in &odd {
            glued.push(format!("{a}binance{b}"));
            dotted.push(format!("{a}.acme.com.{b}"));
        }
    }
    out.run(&brands, &glued, &["name", "username"]);
    out.run(&brands, &dotted, &["domain"]);

    // registrable_domain on the cases of the host tests.
    for input in [
        "https://www.example.com/path?q=1#top", "HTTP://Example.COM:8080/", "//cdn.example.com/x",
        "https://user:pass@example.com@evil.example/login", "example.com.", "example\u{3002}com", "  example.com/a/b  ",
        "example.com\\@evil.example", "mailto://x@example.org", "", "http://", "http://[::1]/", "192.168.0.1",
        "http://10.0.0.1:80/x", "a..b", ".com.", "exa mple.com", "xn--abc-9.com", "\0\0:.:.", "a:b.com",
        "100%.com", "COM", "example.COM", "WwW.example.COM", "example", "example.example", "b.example.example",
        "a.b.example.example", "biz", "domain.biz", "b.domain.biz", "uk.com", "example.uk.com",
        "b.example.uk.com", "ac", "test.ac", "mm", "c.mm", "b.c.mm", "a.b.c.mm", "jp", "test.jp", "www.test.jp",
        "ac.jp", "test.ac.jp", "kyoto.jp", "test.kyoto.jp", "ide.kyoto.jp", "b.ide.kyoto.jp",
        "a.b.ide.kyoto.jp", "c.kobe.jp", "b.c.kobe.jp", "a.b.c.kobe.jp", "city.kobe.jp", "www.city.kobe.jp",
        "ck", "test.ck", "b.test.ck", "a.b.test.ck", "www.ck", "www.www.ck", "a.www.ck", "us", "test.us",
        "ak.us", "test.ak.us", "k12.ak.us", "test.k12.ak.us", "食狮.com.cn", "食狮.公司.cn", "www.食狮.公司.cn",
        "shishi.公司.cn", "公司.cn", "食狮.中国", "www.食狮.中国", "shishi.中国", "中国", "xn--85x722f.com.cn",
        "xn--85x722f.xn--55qx5d.cn", "www.xn--85x722f.xn--55qx5d.cn", "shishi.xn--55qx5d.cn", "xn--55qx5d.cn",
        "xn--85x722f.xn--fiqs8s", "www.xn--85x722f.xn--fiqs8s", "shishi.xn--fiqs8s", "xn--fiqs8s", "github.io",
        "acme.github.io", "www.acme.github.io", "team.github.io", "https://login.acme.co.uk/x",
        "www.xn--pypal-4ve.com", "co.uk", "한국.한국", "www.한국.한국",
    ] {
        out.host(input);
    }

    // One list, case or host per line, so changes show up in a diff.
    let lines = |items: &[Value]| -> String {
        let rows: Vec<String> = items.iter().map(|v| serde_json::to_string(v).unwrap()).collect();
        format!("[\n{}\n]", rows.join(",\n"))
    };
    let about = "Answers of the Rust crate targa-lookalike 0.3.0 for the protected list, recorded by scripts/rust-dump. \
        Cases: [list, mode, candidate] when there is no finding, [list, mode, candidate, finding, score] when there is one; \
        the finding is the Rust serde form, the score the f32 as Rust prints it. registrable: [input, registrable_domain(input)].";
    println!("{{");
    println!("\"about\": {},", json!(about));
    println!("\"crate\": \"targa-lookalike 0.3.0\",");
    println!("\"public_suffix_list\": {},", json!(targa_lookalike::PUBLIC_SUFFIX_LIST_VERSION));
    println!("\"corpora\": {},", Value::Object(counts));
    println!("\"lists\": {},", lines(&out.lists));
    println!("\"cases\": {},", lines(&out.cases));
    println!("\"registrable\": {}", lines(&out.registrable));
    println!("}}");
}
