//! Web plugin: the glue that takes the C++ glue's place in a browser. It
//! describes each member to the runtime in `packages/core/src/web`, which
//! calls a Rust module's C ABI in WebAssembly or a platform module's
//! TypeScript implementation in `web/`.

use std::collections::BTreeSet;
use std::fmt::Write;

use crosstive_ir::{Enum, Field, Member, MemberKind, Module, ModuleKind, Type, View};

use super::Generate;
use crate::abi::{js_name, prefix};
use crate::names::{camel, kebab};
use crate::views::{draws, events_type, handle_type};
use crate::{GENERATED_NOTICE, Output, manifest};

pub struct Web;

/// The platform id this plugin writes for.
const WEB: &str = "web";

/// The runtime codec expression for `ty`.
fn codec(ty: &Type) -> String {
    match ty {
        Type::Unit => "c.unit".into(),
        Type::Bool => "c.bool".into(),
        Type::I8 => "c.i8".into(),
        Type::I16 => "c.i16".into(),
        Type::I32 => "c.i32".into(),
        Type::I64 => "c.i64".into(),
        Type::U8 => "c.u8".into(),
        Type::U16 => "c.u16".into(),
        Type::U32 => "c.u32".into(),
        Type::U64 => "c.u64".into(),
        Type::F32 => "c.f32".into(),
        Type::F64 => "c.f64".into(),
        Type::String => "c.string".into(),
        Type::Bytes => "c.bytes".into(),
        Type::Option { of } => format!("c.option({})", codec(of)),
        Type::List { of } => format!("c.list({})", codec(of)),
        Type::Map { of } => format!("c.map({})", codec(of)),
        Type::Record { name } | Type::Enum { name } => name.clone(),
        Type::Json => "c.json".into(),
    }
}

/// `[['name', () => c.string], ...]`; a thunk lets a field name a type
/// declared later.
fn fields(fields: &[Field]) -> String {
    let items: Vec<String> = fields
        .iter()
        .map(|f| format!("['{}', () => {}]", camel(&f.name), codec(&f.ty)))
        .collect();
    format!("[{}]", items.join(", "))
}

fn variants(item: &Enum) -> String {
    let items: Vec<String> = item
        .variants
        .iter()
        .map(|v| format!("\n  ['{}', {}],", kebab(&v.name), fields(&v.fields)))
        .collect();
    format!("[{}\n]", items.concat())
}

fn params(member: &Member) -> String {
    let items: Vec<String> = member
        .params
        .iter()
        .map(|p| format!("['{}', {}]", camel(&p.name), codec(&p.ty)))
        .collect();
    format!("[{}]", items.join(", "))
}

/// The views the web draws.
fn web_views(module: &Module) -> impl Iterator<Item = &View> {
    module.views.iter().filter(|view| draws(module, view, WEB))
}

fn on_web(module: &Module, member: &Member) -> bool {
    module.platforms.iter().any(|p| p == WEB) && member.runs_on(WEB)
}

/// Adds the records and enums `ty` names, and the ones their fields name.
fn reach(module: &Module, ty: &Type, used: &mut BTreeSet<String>) {
    match ty {
        Type::Option { of } | Type::List { of } | Type::Map { of } => reach(module, of, used),
        Type::Record { name } | Type::Enum { name } => {
            if !used.insert(name.clone()) {
                return;
            }
            let fields: Vec<&Field> = module
                .records
                .iter()
                .filter(|r| &r.name == name)
                .flat_map(|r| &r.fields)
                .chain(
                    module
                        .enums
                        .iter()
                        .filter(|e| &e.name == name)
                        .flat_map(|e| e.variants.iter().flat_map(|v| &v.fields)),
                )
                .collect();
            for field in fields {
                reach(module, &field.ty, used);
            }
        }
        _ => {}
    }
}

/// The records, enums, and errors the members that run on the web use, so
/// the glue declares no codec it never reads.
fn used_types(module: &Module) -> BTreeSet<String> {
    let mut used = BTreeSet::new();
    for member in module.members.iter().filter(|m| on_web(module, m)) {
        for param in &member.params {
            reach(module, &param.ty, &mut used);
        }
        reach(module, &member.returns, &mut used);
        if let Some(error) = &member.error {
            used.insert(error.clone());
            for variant in module
                .errors
                .iter()
                .filter(|e| e.name == *error)
                .flat_map(|e| &e.variants)
            {
                for field in &variant.fields {
                    reach(module, &field.ty, &mut used);
                }
            }
        }
    }
    used
}

fn member(module: &Module, member: &Member) -> String {
    let name = js_name(member);
    if !on_web(module, member) {
        let call = match member.kind {
            MemberKind::Sync => "sync",
            MemberKind::Async => "async",
            MemberKind::Event => "event",
        };
        return format!("{{kind: 'unavailable', name: '{name}', call: '{call}'}}");
    }
    let symbol = &member.name;
    match member.kind {
        MemberKind::Event => format!(
            "{{kind: 'event', name: '{name}', symbol: '{symbol}', payload: {}}}",
            codec(&member.returns)
        ),
        MemberKind::Sync | MemberKind::Async => format!(
            "{{\n      kind: '{}',\n      name: '{name}',\n      symbol: '{symbol}',\n      params: {},\n      returns: {},\n      error: {},\n    }}",
            if member.kind == MemberKind::Sync {
                "sync"
            } else {
                "async"
            },
            params(member),
            codec(&member.returns),
            member.error.as_deref().unwrap_or("null")
        ),
    }
}

fn glue(module: &Module) -> String {
    let name = &module.name;
    let web = module.platforms.iter().any(|p| p == WEB);
    let rust = web && module.kind == ModuleKind::Rust;
    let platform = web && module.kind == ModuleKind::Platform;
    let mut out = String::new();
    writeln!(out, "// {GENERATED_NOTICE}").unwrap();
    if rust {
        writeln!(
            out,
            "//\n// The {name} module on the web: its C ABI, in WebAssembly.\n"
        )
        .unwrap();
        out.push_str("import {c, type RustModule} from 'crosstive/src/web';\n\n");
    } else if platform {
        writeln!(
            out,
            "//\n// The {name} module on the web: its TypeScript implementation in `web/`.\n"
        )
        .unwrap();
        let has_views = web_views(module).next().is_some();
        writeln!(
            out,
            "import {{c, type PlatformModule{}}} from 'crosstive/src/web';\n",
            if has_views { ", type WebView" } else { "" }
        )
        .unwrap();
        // What the compiler checks `web/` against.
        let mut checked: Vec<String> = web_views(module)
            .flat_map(|v| [v.props.clone(), events_type(v), handle_type(v)])
            .collect();
        if !module.members.is_empty() {
            checked.push(format!("{name}Module"));
        }
        checked.sort_unstable();
        writeln!(
            out,
            "import type {{{}}} from '../../src';\nimport * as web from '../../web';\n",
            checked.join(", ")
        )
        .unwrap();
    } else {
        writeln!(out, "//\n// The {name} module does not run on the web.\n").unwrap();
        out.push_str("import {type PlatformModule} from 'crosstive/src/web';\n\n");
    }

    let used = used_types(module);
    for record in module.records.iter().filter(|r| used.contains(&r.name)) {
        writeln!(
            out,
            "const {}: c.Codec = c.record({});\n",
            record.name,
            fields(&record.fields)
        )
        .unwrap();
    }
    for item in module.enums.iter().filter(|e| used.contains(&e.name)) {
        let value = if item.is_plain() {
            let tags: Vec<String> = item
                .variants
                .iter()
                .map(|v| format!("'{}'", kebab(&v.name)))
                .collect();
            format!("c.plainEnum([{}])", tags.join(", "))
        } else {
            format!("c.dataEnum({})", variants(item))
        };
        writeln!(out, "const {}: c.Codec = {value};\n", item.name).unwrap();
    }
    for item in module.errors.iter().filter(|e| used.contains(&e.name)) {
        writeln!(
            out,
            "const {} = c.error('{}', {});\n",
            item.name,
            item.name,
            variants(item)
        )
        .unwrap();
    }

    let kind = if rust { "RustModule" } else { "PlatformModule" };
    writeln!(out, "const module: {kind} = {{").unwrap();
    if rust {
        out.push_str("  kind: 'rust',\n");
        writeln!(out, "  name: '{name}',").unwrap();
        writeln!(out, "  prefix: '{}',", prefix(module)).unwrap();
        writeln!(
            out,
            "  wasm: require('../../{}'),",
            manifest::rust_wasm(module)
        )
        .unwrap();
    } else {
        out.push_str("  kind: 'platform',\n");
        writeln!(out, "  name: '{name}',").unwrap();
        if platform {
            let names: Vec<String> = module
                .members
                .iter()
                .filter(|m| m.runs_on(WEB))
                .map(|m| format!("'{}'", js_name(m)))
                .collect();
            let names = if names.is_empty() {
                "never".to_string()
            } else {
                names.join(" | ")
            };
            // The compiler checks that `web/` has every member the web runs.
            if module.members.is_empty() {
                out.push_str("  implementation: web,\n");
            } else {
                writeln!(
                    out,
                    "  implementation: web satisfies Pick<{name}Module, {names}>,"
                )
                .unwrap();
            }
            let views: Vec<String> = web_views(module)
                .map(|v| {
                    format!(
                        "{0}: web.{0} satisfies WebView<{1}, {2}, {3}>",
                        v.name,
                        v.props,
                        events_type(v),
                        handle_type(v)
                    )
                })
                .collect();
            if !views.is_empty() {
                // Each view is the component `web/` exports under its name.
                writeln!(out, "  views: {{{}}},", views.join(", ")).unwrap();
            }
        } else {
            out.push_str("  implementation: {},\n");
        }
    }
    out.push_str("  members: [\n");
    for item in &module.members {
        writeln!(out, "    {},", member(module, item)).unwrap();
    }
    out.push_str("  ],\n};\n\nexport default module;\n");
    out
}

impl Generate for Web {
    fn id(&self) -> &'static str {
        "web"
    }

    fn generate(&self, module: &Module) -> Vec<Output> {
        vec![Output {
            path: manifest::web_glue(module),
            content: glue(module),
        }]
    }
}
