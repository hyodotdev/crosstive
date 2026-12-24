//! Generator plugins. Each turns the IR into the files of one language or
//! one layer of native glue.

use crosstive_ir::{Enum, Module, Record, Type};

use crate::Output;

pub mod c;
pub mod cpp;
pub mod kotlin;
pub mod reference;
pub mod rust;
pub mod swift;
pub mod ts;
pub mod web;

/// Turns the IR into files. Every plugin implements this.
pub trait Generate {
    /// Short id used in diagnostics: `ts`, `swift`.
    fn id(&self) -> &'static str;

    /// Produces this plugin's files for `module`. A plugin that does not
    /// apply to the module's kind returns nothing.
    fn generate(&self, module: &Module) -> Vec<Output>;
}

/// The hooks a plugin provides when it declares the module's API in a
/// language developers read: TypeScript, Swift, Kotlin.
///
/// To add a language: implement this trait in a new file here, add the
/// output paths to `manifest.rs`, register the plugin in [`plugins`], and
/// add its expected output to the golden fixtures.
pub trait Language: Generate {
    /// Spells an IR type in this language.
    fn map_type(&self, ty: &Type) -> String;

    /// Returns `name`, changed if it collides with a keyword.
    fn escape_keyword(&self, name: &str) -> String;

    /// Spells a `snake_case` field, parameter, or member name.
    fn field_name(&self, snake: &str) -> String;

    /// Writes the declaration of a record.
    fn generate_record(&self, out: &mut String, record: &Record);

    /// Writes the declaration of an enum.
    fn generate_enum(&self, out: &mut String, item: &Enum);

    /// Writes the declaration of an error type.
    fn generate_error(&self, out: &mut String, module: &Module, item: &Enum);
}

/// Every registered plugin.
pub fn plugins() -> Vec<Box<dyn Generate>> {
    vec![
        Box::new(ts::TypeScript),
        Box::new(c::C),
        Box::new(cpp::Cpp),
        Box::new(rust::Rust),
        Box::new(swift::Swift),
        Box::new(kotlin::Kotlin),
        Box::new(web::Web),
        Box::new(reference::Reference),
    ]
}

/// Whether any member, view, or type of `module` names `crosstive::Json`.
pub(crate) fn uses_json(module: &Module) -> bool {
    fn holds(ty: &Type) -> bool {
        match ty {
            Type::Json => true,
            Type::Option { of } | Type::List { of } | Type::Map { of } => holds(of),
            _ => false,
        }
    }
    let members = module
        .members
        .iter()
        .chain(module.views.iter().flat_map(|view| &view.members));
    let variants = module.enums.iter().chain(&module.errors);
    members
        .flat_map(|member| member.params.iter().map(|p| &p.ty).chain([&member.returns]))
        .chain(module.records.iter().flat_map(|r| &r.fields).map(|f| &f.ty))
        .chain(
            variants
                .flat_map(|e| &e.variants)
                .flat_map(|v| &v.fields)
                .map(|f| &f.ty),
        )
        .any(holds)
}

/// Writes `docs` as a `/** ... */` block at `indent`.
pub(crate) fn block_comment(out: &mut String, docs: Option<&str>, indent: &str) {
    let Some(docs) = docs else { return };
    // A zero-width space keeps `*/` and `/*` from ending or nesting the comment, and reads the same.
    let docs = docs.replace("*/", "*\u{200B}/").replace("/*", "/\u{200B}*");
    let lines: Vec<&str> = docs.lines().collect();
    if let [line] = lines.as_slice() {
        out.push_str(&format!("{indent}/** {line} */\n"));
        return;
    }
    out.push_str(&format!("{indent}/**\n"));
    for line in lines {
        let line = format!("{indent} * {line}");
        out.push_str(line.trim_end());
        out.push('\n');
    }
    out.push_str(&format!("{indent} */\n"));
}
