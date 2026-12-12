//! TypeScript plugin: the facade app code imports and its declarations.

use std::collections::BTreeMap;
use std::fmt::Write;

use crosstive_ir::{Enum, Field, Member, MemberKind, Module, Record, Type};

use super::{Generate, Language, block_comment};
use crate::abi::{js_name, limited_to};
use crate::names::{camel, kebab};
use crate::{GENERATED_NOTICE, Output, manifest};

pub struct TypeScript;

/// Words that cannot name a parameter.
const KEYWORDS: &[&str] = &[
    "arguments",
    "await",
    "break",
    "case",
    "catch",
    "class",
    "const",
    "continue",
    "debugger",
    "default",
    "delete",
    "do",
    "else",
    "enum",
    "eval",
    "export",
    "extends",
    "false",
    "finally",
    "for",
    "function",
    "if",
    "implements",
    "import",
    "in",
    "instanceof",
    "interface",
    "let",
    "new",
    "null",
    "package",
    "private",
    "protected",
    "public",
    "return",
    "static",
    "super",
    "switch",
    "this",
    "throw",
    "true",
    "try",
    "typeof",
    "var",
    "void",
    "while",
    "with",
    "yield",
];

/// `["iOS", "tvOS", "Web"]` → `iOS, tvOS, and Web`.
fn list(names: &[&str]) -> String {
    match names {
        [first, middle @ .., last] if !middle.is_empty() => {
            format!("{first}, {}, and {last}", middle.join(", "))
        }
        _ => names.join(" and "),
    }
}

impl Generate for TypeScript {
    fn id(&self) -> &'static str {
        "ts"
    }

    fn generate(&self, module: &Module) -> Vec<Output> {
        vec![
            Output {
                path: manifest::TS_FACADE.to_owned(),
                content: self.render(module, false),
            },
            Output {
                path: manifest::TS_DECLARATIONS.to_owned(),
                content: self.render(module, true),
            },
        ]
    }
}

impl Language for TypeScript {
    fn map_type(&self, ty: &Type) -> String {
        match ty {
            Type::Unit => "void".into(),
            Type::Bool => "boolean".into(),
            Type::I8
            | Type::I16
            | Type::I32
            | Type::U8
            | Type::U16
            | Type::U32
            | Type::F32
            | Type::F64 => "number".into(),
            Type::I64 | Type::U64 => "bigint".into(),
            Type::String => "string".into(),
            Type::Bytes => "ArrayBuffer".into(),
            Type::Option { of } => format!("{} | null", self.map_type(of)),
            Type::List { of } => {
                let item = self.map_type(of);
                if item.contains(" | ") {
                    format!("({item})[]")
                } else {
                    format!("{item}[]")
                }
            }
            Type::Map { of } => format!("Record<string, {}>", self.map_type(of)),
            Type::Record { name } | Type::Enum { name } => name.clone(),
        }
    }

    fn escape_keyword(&self, name: &str) -> String {
        if KEYWORDS.contains(&name) {
            format!("{name}_")
        } else {
            name.to_owned()
        }
    }

    fn field_name(&self, snake: &str) -> String {
        camel(snake)
    }

    fn generate_record(&self, out: &mut String, record: &Record) {
        block_comment(out, record.docs.as_deref(), "");
        writeln!(out, "export interface {} {{", record.name).unwrap();
        self.fields(out, &record.fields, "  ", "");
        out.push_str("}\n");
    }

    fn generate_enum(&self, out: &mut String, item: &Enum) {
        block_comment(out, item.docs.as_deref(), "");
        writeln!(out, "export type {} =", item.name).unwrap();
        let last = item.variants.len() - 1;
        for (index, variant) in item.variants.iter().enumerate() {
            let end = if index == last { ";" } else { "" };
            block_comment(out, variant.docs.as_deref(), "  ");
            let tag = kebab(&variant.name);
            if item.is_plain() {
                writeln!(out, "  | '{tag}'{end}").unwrap();
            } else {
                out.push_str("  | {\n");
                writeln!(out, "      type: '{tag}';").unwrap();
                self.fields(out, &variant.fields, "      ", "");
                writeln!(out, "    }}{end}").unwrap();
            }
        }
    }

    fn generate_error(&self, out: &mut String, _module: &Module, item: &Enum) {
        self.error(out, item, false);
    }
}

impl TypeScript {
    fn fields(&self, out: &mut String, fields: &[Field], indent: &str, modifier: &str) {
        for field in fields {
            block_comment(out, field.docs.as_deref(), indent);
            writeln!(
                out,
                "{indent}{modifier}{}: {};",
                self.field_name(&field.name),
                self.map_type(&field.ty)
            )
            .unwrap();
        }
    }

    /// An error is a class, so `instanceof` works, plus a merged interface
    /// that types `code` and the variant fields.
    fn error(&self, out: &mut String, item: &Enum, declarations: bool) {
        let name = &item.name;
        writeln!(out, "/** Code of a {{@link {name}}}. */").unwrap();
        writeln!(out, "export type {name}Code =").unwrap();
        let last = item.variants.len() - 1;
        for (index, variant) in item.variants.iter().enumerate() {
            block_comment(out, variant.docs.as_deref(), "  ");
            let end = if index == last { ";" } else { "" };
            writeln!(out, "  | '{}'{end}", kebab(&variant.name)).unwrap();
        }
        out.push('\n');

        block_comment(out, item.docs.as_deref(), "");
        let declare = if declarations { "declare " } else { "" };
        writeln!(
            out,
            "export {declare}class {name} extends CrosstiveError {{}}"
        )
        .unwrap();
        writeln!(out, "export interface {name} {{").unwrap();
        writeln!(out, "  readonly code: {name}Code;").unwrap();

        // One optional property per field name, across all variants.
        #[derive(Default)]
        struct Property<'a> {
            types: Vec<String>,
            codes: Vec<String>,
            docs: Option<&'a str>,
        }
        let mut properties: BTreeMap<&str, Property<'_>> = BTreeMap::new();
        for variant in &item.variants {
            for field in variant.fields.iter().filter(|f| f.name != "message") {
                let property = properties.entry(&field.name).or_default();
                let ty = self.map_type(&field.ty);
                if !property.types.contains(&ty) {
                    property.types.push(ty);
                }
                property.codes.push(format!("`{}`", kebab(&variant.name)));
                property.docs = property.docs.or(field.docs.as_deref());
            }
        }
        for (field, property) in properties {
            let set_when = format!("Set when `code` is {}.", property.codes.join(" or "));
            let docs = match property.docs {
                Some(docs) => format!("{docs}\n\n{set_when}"),
                None => set_when,
            };
            block_comment(out, Some(&docs), "  ");
            writeln!(
                out,
                "  readonly {}?: {};",
                self.field_name(field),
                property.types.join(" | ")
            )
            .unwrap();
        }
        out.push_str("}\n");
    }

    /// Says where a member that some platforms lack works, and what calling it
    /// does on the others.
    pub(crate) fn availability(module: &Module, member: &Member) -> Option<String> {
        let names: Vec<&str> = limited_to(module, member)?
            .iter()
            .map(|platform| platform.display_name)
            .collect();
        let elsewhere = match member.kind {
            MemberKind::Async => "it rejects with a\n`CrosstiveError` with code `unavailable`",
            MemberKind::Event => "the listener is\nnever called",
            MemberKind::Sync if member.returns == Type::Unit => "it does nothing",
            MemberKind::Sync => "it returns `null`",
        };
        Some(format!(
            "Available on {} only. On other platforms {elsewhere}.",
            list(&names)
        ))
    }

    /// A parameter's type: a bytes parameter also takes a typed array or a
    /// `DataView`, and a string, passed as its UTF-8 bytes.
    fn param_type(&self, ty: &Type) -> String {
        match ty {
            Type::Bytes => "ArrayBuffer | ArrayBufferView | string".into(),
            _ => self.map_type(ty),
        }
    }

    /// A member as the module interface declares it, without the final `;`.
    pub(crate) fn signature(&self, module: &Module, member: &Member) -> String {
        let mut returns = self.map_type(&member.returns);
        // The type makes the caller handle the platforms that have no value.
        if member.kind == MemberKind::Sync
            && !matches!(member.returns, Type::Unit | Type::Option { .. })
            && limited_to(module, member).is_some()
        {
            returns.push_str(" | null");
        }
        match member.kind {
            MemberKind::Event => format!(
                "{}(listener: (event: {returns}) => void): Subscription",
                js_name(member)
            ),
            MemberKind::Sync | MemberKind::Async => {
                let params: Vec<String> = member
                    .params
                    .iter()
                    .map(|p| {
                        format!(
                            "{}: {}",
                            self.escape_keyword(&self.field_name(&p.name)),
                            self.param_type(&p.ty)
                        )
                    })
                    .collect();
                let returns = if member.kind == MemberKind::Async {
                    format!("Promise<{returns}>")
                } else {
                    returns
                };
                format!(
                    "{}({}): {returns}",
                    self.field_name(&member.name),
                    params.join(", ")
                )
            }
        }
    }

    fn member(&self, out: &mut String, module: &Module, member: &Member) {
        let mut docs = member.docs.clone().unwrap_or_default();
        if let Some(availability) = Self::availability(module, member) {
            write!(docs, "\n\n{availability}").unwrap();
        }
        if let Some(error) = &member.error {
            write!(docs, "\n\n@throws {{{error}}}").unwrap();
        }
        block_comment(out, Some(docs.trim()), "  ");
        writeln!(out, "  {};", self.signature(module, member)).unwrap();
    }

    fn render(&self, module: &Module, declarations: bool) -> String {
        let mut out = String::new();
        writeln!(out, "// {GENERATED_NOTICE}\n").unwrap();

        let has_errors = !module.errors.is_empty();
        let has_events = module.members.iter().any(|m| m.kind == MemberKind::Event);
        let mut imports = Vec::new();
        if has_errors {
            imports.push("CrosstiveError");
        }
        if !declarations {
            imports.push("requireModule");
        }
        if has_events {
            imports.push("type Subscription");
        }
        if !imports.is_empty() {
            writeln!(out, "import {{{}}} from 'crosstive';\n", imports.join(", ")).unwrap();
        }

        for record in &module.records {
            self.generate_record(&mut out, record);
            out.push('\n');
        }
        for item in &module.enums {
            self.generate_enum(&mut out, item);
            out.push('\n');
        }
        for item in &module.errors {
            self.error(&mut out, item, declarations);
            out.push('\n');
        }

        let name = &module.name;
        block_comment(&mut out, module.docs.as_deref(), "");
        writeln!(out, "export interface {name}Module {{").unwrap();
        for (index, member) in module.members.iter().enumerate() {
            if index > 0 {
                out.push('\n');
            }
            self.member(&mut out, module, member);
        }
        out.push_str("}\n\n");

        block_comment(&mut out, module.docs.as_deref(), "");
        if declarations {
            writeln!(out, "export declare const {name}: {name}Module;").unwrap();
        } else {
            let errors: Vec<&str> = module.errors.iter().map(|e| e.name.as_str()).collect();
            writeln!(
                out,
                "export const {name}: {name}Module = requireModule<{name}Module>('{name}', {{{}}});",
                errors.join(", ")
            )
            .unwrap();
        }
        out
    }
}
