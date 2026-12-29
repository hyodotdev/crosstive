//! Spec docs name members in Rust's spelling. This turns the names into the
//! ones JavaScript developers write.

use std::collections::{HashMap, HashSet};

use crosstive_ir::{Field, Member, MemberKind, Module, Type, Variant};

use crate::names::{camel, kebab, pascal};

/// `module` with the names inside backticks of its docs spelled as in
/// JavaScript: `from_ms` as `fromMs`, the event `changed` as `onChanged`, the
/// variant `NotAsked` as `"not-asked"`, and `None` as `null`. `CameraMode::Photo`
/// names the variant where `Photo` alone is something else.
pub fn for_javascript(module: &Module) -> Module {
    let names = Names::of(module);
    let mut module = module.clone();
    // `None` is also the name of a variant in some modules; the type tells which one it is.
    let typed = |docs: &mut Option<String>, ty: &Type| {
        if let Some(text) = docs {
            *text = match ty {
                Type::Option { .. } => names.spell(&text.replace("`None`", "`null`")),
                _ => names.spell(text),
            };
        }
    };
    let docs = |docs: &mut Option<String>| typed(docs, &Type::Unit);
    let fields = |fields: &mut Vec<Field>| {
        for field in fields {
            typed(&mut field.docs, &field.ty);
        }
    };
    let members = |members: &mut Vec<Member>| {
        for member in members {
            typed(&mut member.docs, &member.returns);
            fields(&mut member.params);
        }
    };
    docs(&mut module.docs);
    members(&mut module.members);
    for view in &mut module.views {
        docs(&mut view.docs);
        members(&mut view.members);
    }
    for record in &mut module.records {
        docs(&mut record.docs);
        fields(&mut record.fields);
    }
    for item in module.enums.iter_mut().chain(&mut module.errors) {
        docs(&mut item.docs);
        for variant in &mut item.variants {
            docs(&mut variant.docs);
            fields(&mut variant.fields);
        }
    }
    module
}

struct Names(HashMap<String, String>);

impl Names {
    fn of(module: &Module) -> Self {
        let mut names = HashMap::from([("None".to_owned(), "null".to_owned())]);
        let types: HashSet<&str> = [module.name.as_str(), "View", "Image", "Text"]
            .into_iter()
            .chain(module.views.iter().map(|view| view.name.as_str()))
            .chain(module.records.iter().map(|record| record.name.as_str()))
            .collect();
        let enums = || module.enums.iter().chain(&module.errors);
        for item in enums() {
            for Variant { name, .. } in &item.variants {
                let code = format!("\"{}\"", kebab(name));
                names.insert(format!("{}::{name}", item.name), code.clone());
                if !types.contains(name.as_str()) {
                    names.insert(name.clone(), code);
                }
            }
        }
        let members = || {
            let views = module.views.iter().flat_map(|view| &view.members);
            module.members.iter().chain(views)
        };
        for event in members().filter(|member| member.kind == MemberKind::Event) {
            names.insert(event.name.clone(), format!("on{}", pascal(&event.name)));
        }
        let fields = members()
            .flat_map(|member| &member.params)
            .chain(module.records.iter().flat_map(|record| &record.fields))
            .chain(
                enums()
                    .flat_map(|item| &item.variants)
                    .flat_map(|variant| &variant.fields),
            )
            .map(|field| &field.name);
        let calls = members()
            .filter(|member| member.kind != MemberKind::Event)
            .map(|member| &member.name);
        for name in fields.chain(calls) {
            names.insert(name.clone(), camel(name));
        }
        Self(names)
    }

    fn spell(&self, docs: &str) -> String {
        let spans: Vec<String> = docs
            .split('`')
            .enumerate()
            .map(|(index, span)| match index % 2 {
                1 => self.code(span),
                _ => span.to_owned(),
            })
            .collect();
        spans.join("`")
    }

    /// The name in `span`, also before `(...)` and after a `.`.
    fn code(&self, span: &str) -> String {
        if let Some(name) = self.0.get(span) {
            return name.clone();
        }
        if span.contains(char::is_whitespace) || span.contains(['"', '\'', '/']) {
            return span.to_owned();
        }
        let end = |c: char| !(c.is_ascii_alphanumeric() || c == '_');
        span.split_inclusive(end)
            .map(|part| {
                let name = part.trim_end_matches(end);
                match self.0.get(name).filter(|_| name.contains('_')) {
                    Some(spelled) => format!("{spelled}{}", &part[name.len()..]),
                    None => part.to_owned(),
                }
            })
            .collect()
    }
}
