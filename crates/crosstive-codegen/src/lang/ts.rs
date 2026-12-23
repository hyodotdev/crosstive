//! TypeScript plugin: the facade app code imports and its declarations.

use std::collections::{BTreeMap, BTreeSet};
use std::fmt::Write;

use crosstive_ir::{Enum, Field, Member, MemberKind, Module, PLATFORMS, Record, Type, View};

use super::{Generate, Language, block_comment, uses_json};
use crate::abi::{js_name, limited_to, required_params};
use crate::names::{camel, kebab};
use crate::views::{self, Role, handler_name};
use crate::{GENERATED_NOTICE, Output, doc_names, manifest};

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
        let spelled = doc_names::for_javascript(module);
        vec![
            Output {
                path: manifest::TS_FACADE.to_owned(),
                content: self.render(&spelled, false),
            },
            Output {
                path: manifest::TS_DECLARATIONS.to_owned(),
                content: self.render(&spelled, true),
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
            Type::Json => "Json".into(),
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
        self.record(out, record, false);
    }

    fn generate_enum(&self, out: &mut String, item: &Enum) {
        self.enumeration(out, item, false);
    }

    fn generate_error(&self, out: &mut String, _module: &Module, item: &Enum) {
        self.error(out, item, false);
    }
}

/// Whether `ty` is a list of objects with any values, such as database rows.
pub(crate) fn is_rows(ty: &Type) -> bool {
    matches!(ty, Type::List { of } if matches!(&**of, Type::Map { of } if **of == Type::Json))
}

/// Names of the records and enums `ty` holds, directly or through another.
fn names_in<'a>(module: &'a Module, ty: &'a Type, found: &mut BTreeSet<&'a str>) {
    match ty {
        Type::Option { of } | Type::List { of } | Type::Map { of } => names_in(module, of, found),
        Type::Record { name } if found.insert(name) => {
            for field in module.record(name).into_iter().flat_map(|r| &r.fields) {
                names_in(module, &field.ty, found);
            }
        }
        Type::Enum { name } if found.insert(name) => {
            let variants = module
                .enumeration(name)
                .into_iter()
                .flat_map(|e| &e.variants);
            for field in variants.flat_map(|variant| &variant.fields) {
                names_in(module, &field.ty, found);
            }
        }
        _ => {}
    }
}

/// Adds the record `name` and what it holds; false when it was there already.
fn found_record<'a>(module: &'a Module, name: &'a str, found: &mut BTreeSet<&'a str>) -> bool {
    let Some(record) = module.record(name) else {
        return false;
    };
    if !found.insert(&record.name) {
        return false;
    }
    for field in &record.fields {
        names_in(module, &field.ty, found);
    }
    true
}

/// Names of the types JavaScript only passes in. Nothing hands one out, so
/// what it leaves out needs no `null`.
fn arguments_only(module: &Module) -> BTreeSet<&str> {
    let (mut passed, mut returned) = (BTreeSet::new(), BTreeSet::new());
    let members = module
        .members
        .iter()
        .chain(module.views.iter().flat_map(|view| &view.members));
    for member in members {
        for param in &member.params {
            names_in(module, &param.ty, &mut passed);
        }
        names_in(module, &member.returns, &mut returned);
    }
    for view in &module.views {
        found_record(module, &view.props, &mut passed);
    }
    for field in module
        .errors
        .iter()
        .flat_map(|e| &e.variants)
        .flat_map(|v| &v.fields)
    {
        names_in(module, &field.ty, &mut returned);
    }
    passed.difference(&returned).copied().collect()
}

impl TypeScript {
    /// `passed_in`: JavaScript may leave an optional field out.
    fn record(&self, out: &mut String, record: &Record, passed_in: bool) {
        block_comment(out, record.docs.as_deref(), "");
        writeln!(out, "export interface {} {{", record.name).unwrap();
        self.fields(out, &record.fields, "  ", passed_in);
        out.push_str("}\n");
    }

    fn enumeration(&self, out: &mut String, item: &Enum, passed_in: bool) {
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
                self.fields(out, &variant.fields, "      ", passed_in);
                writeln!(out, "    }}{end}").unwrap();
            }
        }
    }

    fn fields(&self, out: &mut String, fields: &[Field], indent: &str, passed_in: bool) {
        for field in fields {
            block_comment(out, field.docs.as_deref(), indent);
            writeln!(
                out,
                "{indent}{}{}: {};",
                self.field_name(&field.name),
                if passed_in && matches!(field.ty, Type::Option { .. }) {
                    "?"
                } else {
                    ""
                },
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

    /// The parameters of a call. Those JavaScript may leave out have a `?`.
    fn params(&self, module: &Module, member: &Member) -> String {
        let required = required_params(module, member);
        let params = member.params.iter().enumerate().map(|(index, param)| {
            let name = self.escape_keyword(&self.field_name(&param.name));
            let mark = if index < required { "" } else { "?" };
            format!("{name}{mark}: {}", self.param_type(&param.ty))
        });
        params.collect::<Vec<_>>().join(", ")
    }

    /// A member as the module interface declares it, without the final `;`.
    pub(crate) fn signature(&self, module: &Module, member: &Member) -> String {
        // Only the caller knows the columns of a row, so it names their type.
        let rows = member.kind != MemberKind::Event && is_rows(&member.returns);
        let (row, mut returns) = if rows {
            ("<Row = Record<string, Json>>", "Row[]".to_owned())
        } else {
            ("", self.map_type(&member.returns))
        };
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
                let returns = if member.kind == MemberKind::Async {
                    format!("Promise<{returns}>")
                } else {
                    returns
                };
                format!(
                    "{}{row}({}): {returns}",
                    self.field_name(&member.name),
                    self.params(module, member)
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

    /// A command as the handle declares it, without the final `;`.
    pub(crate) fn command(&self, module: &Module, command: &Member) -> String {
        format!(
            "{}({}): void",
            self.field_name(&command.name),
            self.params(module, command)
        )
    }

    /// The prop that takes an event's handler, without the final `;`.
    pub(crate) fn handler(&self, event: &Member) -> String {
        format!("{}?: {}", handler_name(event), self.handler_type(event))
    }

    /// The function an event's handler is.
    pub(crate) fn handler_type(&self, event: &Member) -> String {
        match &event.returns {
            Type::Unit => "() => void".into(),
            ty => format!("(event: {}) => void", self.map_type(ty)),
        }
    }

    /// Says where a view that some platforms lack is drawn.
    pub(crate) fn view_availability(module: &Module, view: &View) -> Option<String> {
        let on = views::drawn_by(module, view);
        let names: Vec<&str> = on.iter().map(|p| p.display_name).collect();
        (names.len() < PLATFORMS.len()).then(|| {
            format!(
                "Available on {} only. On other platforms it draws nothing.",
                list(&names)
            )
        })
    }

    /// One view: its handlers, what a `ref` to it holds, and its component.
    fn view(&self, out: &mut String, module: &Module, view: &View, declarations: bool) {
        let name = &view.name;
        let events = views::events_type(view);
        let handle = views::handle_type(view);
        writeln!(
            out,
            "/** The events of a {{@link {name}}}, as the props that take their handlers. */"
        )
        .unwrap();
        writeln!(out, "export interface {events} {{").unwrap();
        for event in view.events() {
            block_comment(out, event.docs.as_deref(), "  ");
            writeln!(out, "  {};", self.handler(event)).unwrap();
        }
        out.push_str("}\n\n");
        writeln!(out, "/** What a `ref` to a {{@link {name}}} holds. */").unwrap();
        writeln!(out, "export interface {handle} {{").unwrap();
        for command in view.commands() {
            block_comment(out, command.docs.as_deref(), "  ");
            writeln!(out, "  {};", self.command(module, command)).unwrap();
        }
        out.push_str("}\n\n");

        let mut docs = view.docs.clone().unwrap_or_default();
        write!(
            docs,
            "\n\nTakes the fields of {{@link {}}}, the handlers of {{@link {events}}}, and the\n\
             props of React Native's `View`. Its size comes from `style`.",
            view.props
        )
        .unwrap();
        if let Some(availability) = Self::view_availability(module, view) {
            write!(docs, "\n\n{availability}").unwrap();
        }
        block_comment(out, Some(docs.trim()), "");
        let ty = format!("ViewComponent<{}, {events}, {handle}>", view.props);
        if declarations {
            writeln!(out, "export declare const {name}: {ty};").unwrap();
            return;
        }
        let hidden = views::hidden(module);
        let of_view: Vec<_> = hidden.iter().filter(|hidden| hidden.view == view).collect();
        let method = |role: Role<'_>| {
            let found = of_view.iter().find(|hidden| hidden.role == role);
            js_name(&found.expect("every role has a member").member)
        };
        let props: Vec<String> = module
            .record(&view.props)
            .into_iter()
            .flat_map(|record| &record.fields)
            .map(|field| format!("'{}'", self.field_name(&field.name)))
            .collect();
        let commands: Vec<String> = view
            .commands()
            .map(|command| {
                format!(
                    "{}: '{}'",
                    self.field_name(&command.name),
                    method(Role::Command(command))
                )
            })
            .collect();
        let handlers: Vec<String> = view
            .events()
            .map(|event| format!("{}: '{}'", handler_name(event), method(Role::Event(event))))
            .collect();
        writeln!(
            out,
            "export const {name}: {ty} = createView('{}', {{",
            module.name
        )
        .unwrap();
        writeln!(out, "  name: '{name}',").unwrap();
        writeln!(out, "  props: [{}],", props.join(", ")).unwrap();
        writeln!(out, "  update: '{}',", method(Role::Props)).unwrap();
        writeln!(out, "  drop: '{}',", method(Role::Drop)).unwrap();
        writeln!(out, "  commands: {{{}}},", commands.join(", ")).unwrap();
        writeln!(out, "  events: {{{}}},", handlers.join(", ")).unwrap();
        let on: Vec<String> = views::drawn_by(module, view)
            .iter()
            .map(|p| format!("'{}'", p.id))
            .collect();
        writeln!(out, "  platforms: [{}],", on.join(", ")).unwrap();
        out.push_str("});\n");
    }

    fn render(&self, module: &Module, declarations: bool) -> String {
        let mut out = String::new();
        writeln!(out, "// {GENERATED_NOTICE}\n").unwrap();

        let has_errors = !module.errors.is_empty();
        let has_events = module.members.iter().any(|m| m.kind == MemberKind::Event);
        let has_members = !module.members.is_empty();
        let has_views = !module.views.is_empty();
        let mut imports = Vec::new();
        if has_errors {
            imports.push("CrosstiveError");
        }
        if has_views && !declarations {
            imports.push("createView");
        }
        if has_members && !declarations {
            imports.push("requireModule");
        }
        if uses_json(module) {
            imports.push("type Json");
        }
        if has_events {
            imports.push("type Subscription");
        }
        if has_views {
            imports.push("type ViewComponent");
        }
        if !imports.is_empty() {
            writeln!(out, "import {{{}}} from 'crosstive';\n", imports.join(", ")).unwrap();
        }

        let passed_in = arguments_only(module);
        for record in &module.records {
            self.record(&mut out, record, passed_in.contains(record.name.as_str()));
            out.push('\n');
        }
        for item in &module.enums {
            self.enumeration(&mut out, item, passed_in.contains(item.name.as_str()));
            out.push('\n');
        }
        for item in &module.errors {
            self.error(&mut out, item, declarations);
            out.push('\n');
        }

        for view in &module.views {
            self.view(&mut out, module, view, declarations);
            out.push('\n');
        }
        if !has_members {
            out.truncate(out.trim_end().len());
            out.push('\n');
            return out;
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
            write!(
                out,
                "export const {name}: {name}Module = requireModule<{name}Module>('{name}', {{{}}}",
                errors.join(", ")
            )
            .unwrap();
            error_messages(&mut out, module);
            out.push_str(");\n");
        }
        out
    }
}

/// Writes what each error code means, for the errors that carry no message of
/// their own: the first paragraph of the variant's docs.
fn error_messages(out: &mut String, module: &Module) {
    let messages = |item: &Enum| -> Vec<String> {
        item.variants
            .iter()
            .filter(|variant| variant.fields.iter().all(|field| field.name != "message"))
            .filter_map(|variant| {
                let first = variant.docs.as_deref()?.split("\n\n").next()?;
                let text = first.split_whitespace().collect::<Vec<_>>().join(" ");
                Some(format!("    {:?}: {text:?},\n", kebab(&variant.name)))
            })
            .collect()
    };
    let errors: Vec<String> = module
        .errors
        .iter()
        .map(|item| (item, messages(item)))
        .filter(|(_, messages)| !messages.is_empty())
        .map(|(item, messages)| format!("  {}: {{\n{}  }},\n", item.name, messages.concat()))
        .collect();
    if !errors.is_empty() {
        write!(out, ", {{\n{}}}", errors.concat()).unwrap();
    }
}
