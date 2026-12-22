//! Reads a spec crate's Rust source into the IR.
//!
//! The parser accepts declarations only and reports every problem it finds
//! with a file, line, and column, so one run shows the whole punch list.

use std::collections::{BTreeMap, BTreeSet};
use std::fmt;

use crosstive_ir::{
    Enum, Field, IR_VERSION, Member, MemberKind, Module, ModuleKind, PLATFORMS, Record,
    Requirement, Type, Variant, View, platform,
};
use proc_macro2::Span;
use syn::spanned::Spanned;

use crate::lang::ts::is_rows;
use crate::names::camel;
use crate::{abi, views};

/// One source file of a spec crate.
#[derive(Debug, Clone)]
pub struct SourceFile {
    /// Path shown in error messages.
    pub path: String,
    pub text: String,
}

/// A problem in a spec, located in its source.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SpecError {
    pub file: String,
    pub line: usize,
    pub column: usize,
    pub message: String,
    /// How to fix it, when the parser knows.
    pub help: Option<String>,
}

impl fmt::Display for SpecError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(
            f,
            "{} at {}:{}:{}.",
            self.message, self.file, self.line, self.column
        )?;
        if let Some(help) = &self.help {
            write!(f, " {help}")?;
        }
        Ok(())
    }
}

/// Parses the source files of one spec crate into a module.
pub fn parse_spec(files: &[SourceFile]) -> Result<Module, Vec<SpecError>> {
    let mut parser = Parser::default();
    for file in files {
        parser.file = file.path.clone();
        match syn::parse_file(&file.text) {
            Ok(ast) => parser.items(&ast.items),
            Err(error) => parser.error(error.span(), format!("Invalid Rust: {error}"), None),
        }
    }
    parser.finish()
}

/// What a named type was declared as.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Declared {
    Record,
    Enum,
    Error,
    View,
}

/// Where an item was declared, for a problem found once the whole spec is read.
#[derive(Clone)]
struct Site {
    file: String,
    span: Span,
}

/// Prop names React and React Native give every component.
const RESERVED_PROPS: &[&str] = &["children", "key", "ref", "style"];

/// A use of a named type, checked once every declaration is known.
struct NamedUse {
    name: String,
    file: String,
    span: Span,
    /// True in the error position of `Result<T, E>`.
    as_error: bool,
}

#[derive(Default)]
struct Parser {
    file: String,
    errors: Vec<SpecError>,
    module: Option<(Module, Site)>,
    /// Where each member of the module is, in their order.
    member_sites: Vec<Site>,
    views: Vec<(View, Site)>,
    records: Vec<Record>,
    enums: Vec<Enum>,
    error_types: Vec<Enum>,
    declared: BTreeMap<String, Declared>,
    uses: Vec<NamedUse>,
}

impl Parser {
    fn error(&mut self, span: Span, message: impl Into<String>, help: Option<&str>) {
        let start = span.start();
        self.errors.push(SpecError {
            file: self.file.clone(),
            line: start.line,
            column: start.column + 1,
            message: message.into(),
            help: help.map(str::to_owned),
        });
    }

    fn items(&mut self, items: &[syn::Item]) {
        for item in items {
            match item {
                syn::Item::Use(_) => {}
                syn::Item::Mod(module) if module.content.is_none() => {}
                syn::Item::Struct(item) => self.record(item),
                syn::Item::Enum(item) => self.enumeration(item),
                syn::Item::Trait(item) => self.spec_trait(item),
                other => self.error(
                    other.span(),
                    format!("A spec holds declarations only: found {}", describe(other)),
                    Some(
                        "Move logic to the implementation; a spec has `use`, `mod x;`, \
                         and types or traits marked `#[crosstive::...]`.",
                    ),
                ),
            }
        }
    }

    /// Splits attributes into doc text and `#[crosstive::name]` attributes,
    /// reporting anything else.
    fn attributes<'a>(&mut self, attrs: &'a [syn::Attribute]) -> (Option<String>, Marks<'a>) {
        let mut docs = Vec::new();
        let mut marks = Vec::new();
        for attr in attrs {
            let path = attr.path();
            if path.is_ident("doc") {
                if let syn::Meta::NameValue(meta) = &attr.meta
                    && let syn::Expr::Lit(lit) = &meta.value
                    && let syn::Lit::Str(text) = &lit.lit
                {
                    let line = text.value();
                    docs.push(line.strip_prefix(' ').unwrap_or(&line).to_owned());
                }
            } else if path.segments.len() == 2 && path.segments[0].ident == "crosstive" {
                marks.push((path.segments[1].ident.to_string(), attr));
            } else {
                self.error(
                    attr.span(),
                    "This attribute is not allowed in a spec",
                    Some("Use `///` comments and `#[crosstive::...]` attributes only."),
                );
            }
        }
        let docs = docs.join("\n").trim().to_owned();
        ((!docs.is_empty()).then_some(docs), marks)
    }

    fn require_docs(&mut self, docs: &Option<String>, span: Span, what: &str) {
        if docs.is_none() {
            self.error(
                span,
                format!("{what} has no documentation"),
                Some("Add a `///` comment; it becomes the API reference."),
            );
        }
    }

    fn require_public(&mut self, vis: &syn::Visibility, span: Span, what: &str) {
        if !matches!(vis, syn::Visibility::Public(_)) {
            self.error(span, format!("{what} must be `pub`"), None);
        }
    }

    fn reject_generics(&mut self, generics: &syn::Generics) {
        if !generics.params.is_empty() || generics.where_clause.is_some() {
            self.error(
                generics.span(),
                "Lifetime and generic parameters are not allowed in a spec",
                None,
            );
        }
    }

    fn declare(&mut self, ident: &syn::Ident, declared: Declared) -> bool {
        let name = ident.to_string();
        if !is_pascal_case(&name) {
            self.error(
                ident.span(),
                format!("Type name `{name}` must be PascalCase"),
                None,
            );
        }
        if name == "Json" {
            self.error(
                ident.span(),
                "Type name `Json` is taken by `crosstive::Json`",
                None,
            );
        }
        if self.declared.insert(name.clone(), declared).is_some() {
            self.error(
                ident.span(),
                format!("Type `{name}` is declared twice"),
                None,
            );
            return false;
        }
        true
    }

    fn record(&mut self, item: &syn::ItemStruct) {
        let (docs, marks) = self.attributes(&item.attrs);
        if !self.only_mark(&marks, "record", item.ident.span(), "struct") {
            return;
        }
        self.require_public(&item.vis, item.ident.span(), "A record");
        self.reject_generics(&item.generics);
        self.require_docs(&docs, item.ident.span(), "A record");
        let fields = self.fields(&item.fields, item.ident.span(), true);
        if self.declare(&item.ident, Declared::Record) {
            self.records.push(Record {
                name: item.ident.to_string(),
                docs,
                fields,
            });
        }
    }

    fn enumeration(&mut self, item: &syn::ItemEnum) {
        let (docs, marks) = self.attributes(&item.attrs);
        let declared = match marks.as_slice() {
            [(name, _)] if name == "enumeration" => Declared::Enum,
            [(name, _)] if name == "error" => Declared::Error,
            _ => {
                self.error(
                    item.ident.span(),
                    "An enum in a spec needs exactly one of `#[crosstive::enumeration]` \
                     or `#[crosstive::error]`",
                    None,
                );
                return;
            }
        };
        let what = if declared == Declared::Error {
            "An error"
        } else {
            "An enum"
        };
        self.require_public(&item.vis, item.ident.span(), what);
        self.reject_generics(&item.generics);
        self.require_docs(&docs, item.ident.span(), what);
        if item.variants.is_empty() {
            self.error(
                item.ident.span(),
                format!("{what} needs at least one variant"),
                None,
            );
        }
        let mut variants = Vec::new();
        let mut seen = BTreeSet::new();
        for variant in &item.variants {
            let (variant_docs, variant_marks) = self.attributes(&variant.attrs);
            for (_, attr) in &variant_marks {
                self.error(
                    attr.span(),
                    "This attribute is not allowed on a variant",
                    None,
                );
            }
            if let Some((_, value)) = &variant.discriminant {
                self.error(value.span(), "Explicit discriminants are not allowed", None);
            }
            if declared == Declared::Error {
                // It is the message of the error.
                self.require_docs(&variant_docs, variant.ident.span(), "A variant of an error");
            }
            let name = variant.ident.to_string();
            if !is_pascal_case(&name) {
                self.error(
                    variant.ident.span(),
                    format!("Variant name `{name}` must be PascalCase"),
                    None,
                );
            }
            if !seen.insert(name.clone()) {
                self.error(
                    variant.ident.span(),
                    format!("Variant `{name}` is declared twice"),
                    None,
                );
            }
            let fields = self.fields(&variant.fields, variant.ident.span(), false);
            for field in &fields {
                let reserved: &[&str] = match declared {
                    Declared::Error => &["code", "module", "name", "stack", "cause"],
                    _ => &["type"],
                };
                if reserved.contains(&field.name.as_str()) {
                    self.error(
                        variant.ident.span(),
                        format!(
                            "Field name `{}` in variant `{name}` is reserved",
                            field.name
                        ),
                        Some("Generated JavaScript values use that property."),
                    );
                }
                if declared == Declared::Error
                    && field.name == "message"
                    && field.ty != Type::String
                {
                    self.error(
                        variant.ident.span(),
                        format!("Field `message` in variant `{name}` must be a `String`"),
                        Some("It becomes the JavaScript error's message."),
                    );
                }
            }
            variants.push(Variant {
                name,
                docs: variant_docs,
                fields,
            });
        }
        if self.declare(&item.ident, declared) {
            let parsed = Enum {
                name: item.ident.to_string(),
                docs,
                variants,
            };
            match declared {
                Declared::Error => self.error_types.push(parsed),
                _ => self.enums.push(parsed),
            }
        }
    }

    /// Parses named fields. A record needs `pub` fields; variant fields have
    /// no visibility.
    fn fields(&mut self, fields: &syn::Fields, owner: Span, in_record: bool) -> Vec<Field> {
        let named = match fields {
            syn::Fields::Named(named) => &named.named,
            syn::Fields::Unit if !in_record => return Vec::new(),
            syn::Fields::Unit => {
                self.error(owner, "A record needs at least one field", None);
                return Vec::new();
            }
            syn::Fields::Unnamed(unnamed) => {
                self.error(
                    unnamed.span(),
                    "Tuple fields are not supported",
                    Some("Name each field: `{ message: String }`."),
                );
                return Vec::new();
            }
        };
        if named.is_empty() && in_record {
            self.error(owner, "A record needs at least one field", None);
        }
        let mut parsed = Vec::new();
        let mut seen = BTreeSet::new();
        for field in named {
            let ident = field.ident.as_ref().expect("named field");
            let (docs, marks) = self.attributes(&field.attrs);
            for (_, attr) in &marks {
                self.error(
                    attr.span(),
                    "This attribute is not allowed on a field",
                    None,
                );
            }
            if in_record {
                self.require_public(&field.vis, ident.span(), "A record field");
            }
            if let Some((_, value)) = &field.default {
                self.error(value.span(), "Field defaults are not allowed", None);
            }
            let name = ident_name(ident);
            self.check_snake_case(&name, ident.span(), "Field");
            if !seen.insert(name.clone()) {
                self.error(
                    ident.span(),
                    format!("Field `{name}` is declared twice"),
                    None,
                );
            }
            if let Some(ty) = self.value_type(&field.ty) {
                parsed.push(Field { name, ty, docs });
            }
        }
        parsed
    }

    /// A trait is the module, or a view when it carries `#[crosstive::view]`.
    fn spec_trait(&mut self, item: &syn::ItemTrait) {
        let (docs, marks) = self.attributes(&item.attrs);
        if marks.iter().any(|(name, _)| name == "view") {
            self.view_trait(item, docs, &marks);
        } else {
            self.module_trait(item, docs, &marks);
        }
    }

    /// What a module trait and a view trait share. `what` is `module` or `view`.
    fn check_trait(&mut self, item: &syn::ItemTrait, docs: &Option<String>, what: &str) {
        let span = item.ident.span();
        self.require_public(&item.vis, span, &format!("A {what} trait"));
        self.reject_generics(&item.generics);
        self.require_docs(docs, span, &format!("A {what}"));
        if !item.supertraits.is_empty() {
            self.error(
                item.supertraits.span(),
                format!("A {what} trait cannot have supertraits"),
                None,
            );
        }
        if item.unsafety.is_some() {
            self.error(span, format!("A {what} trait cannot be `unsafe`"), None);
        }
    }

    fn site(&self, span: Span) -> Site {
        Site {
            file: self.file.clone(),
            span,
        }
    }

    fn error_at(&mut self, site: &Site, message: impl Into<String>, help: Option<&str>) {
        self.file = site.file.clone();
        self.error(site.span, message, help);
    }

    fn view_trait(&mut self, item: &syn::ItemTrait, docs: Option<String>, marks: &Marks<'_>) {
        let mut attr = None;
        let mut platforms = None;
        let mut problems = Vec::new();
        for (mark, found) in marks {
            let parsed = match mark.as_str() {
                "view" if attr.is_none() => {
                    attr = Some(*found);
                    Ok(())
                }
                "platforms" if platforms.is_none() => found.parse_nested_meta(|meta| {
                    let id = meta.path.require_ident()?.to_string();
                    check_platform(&id, meta.path.span(), &mut problems);
                    platforms.get_or_insert_with(Vec::new).push(id);
                    Ok(())
                }),
                _ => {
                    self.error(
                        found.span(),
                        format!("`#[crosstive::{mark}]` is not allowed on this view"),
                        Some("A view trait takes `view(...)` once and `platforms(...)` once."),
                    );
                    Ok(())
                }
            };
            if let Err(error) = parsed {
                self.error(error.span(), error.to_string(), None);
            }
        }
        let attr = attr.expect("a view trait carries `#[crosstive::view]`");
        self.check_trait(item, &docs, "view");

        let mut name = item.ident.to_string();
        let mut props = None;
        let parsed = attr.parse_nested_meta(|meta| {
            if meta.path.is_ident("name") {
                name = meta.value()?.parse::<syn::LitStr>()?.value();
            } else if meta.path.is_ident("props") {
                props = Some(meta.value()?.parse::<syn::Ident>()?);
            } else {
                return Err(meta.error("Unknown `#[crosstive::view]` argument"));
            }
            Ok(())
        });
        if let Err(error) = parsed {
            self.error(error.span(), error.to_string(), None);
        }
        for (problem_span, message, help) in problems {
            self.error(problem_span, message, help);
        }
        if item.ident != name.as_str() {
            self.error(
                attr.span(),
                format!(
                    "View name `{name}` must match the trait name `{}`",
                    item.ident
                ),
                Some("Generated code names the component and the view class after it."),
            );
        }
        let Some(props) = props else {
            self.error(
                attr.span(),
                "`#[crosstive::view]` needs `props`",
                Some("Name the record that holds the props: `props = ImageProps`."),
            );
            return;
        };
        if let Some(list) = &mut platforms {
            list.sort();
            list.dedup();
        }

        let every: Vec<String> = PLATFORMS.iter().map(|p| p.id.to_owned()).collect();
        let mut members = Vec::new();
        let mut seen = BTreeSet::new();
        for trait_item in &item.items {
            let syn::TraitItem::Fn(function) = trait_item else {
                self.error(trait_item.span(), "A view trait holds functions only", None);
                continue;
            };
            let Some(member) = self.member(function, &every) else {
                continue;
            };
            let member_span = function.sig.ident.span();
            if member.platforms.is_some() || !member.requires.is_empty() {
                self.error(
                    member_span,
                    format!(
                        "`{}` cannot be limited or require anything by itself",
                        member.name
                    ),
                    Some("Put `#[crosstive::platforms(...)]` on the view trait."),
                );
            }
            let command = member.kind != MemberKind::Event;
            if command
                && (member.kind == MemberKind::Async
                    || member.returns != Type::Unit
                    || member.error.is_some())
            {
                self.error(
                    member_span,
                    format!(
                        "Command `{}` must be a plain `fn` that returns nothing",
                        member.name
                    ),
                    Some("A view reports back through an event."),
                );
            }
            if !seen.insert(member.name.clone()) {
                self.error(
                    member_span,
                    format!("Member `{}` is declared twice", member.name),
                    None,
                );
            }
            members.push(member);
        }
        if self.declare(&item.ident, Declared::View) {
            let site = self.site(props.span());
            self.views.push((
                View {
                    name,
                    docs,
                    props: props.to_string(),
                    members,
                    platforms,
                },
                site,
            ));
        }
    }

    fn module_trait(&mut self, item: &syn::ItemTrait, docs: Option<String>, marks: &Marks<'_>) {
        if !self.only_mark(marks, "module", item.ident.span(), "trait") {
            return;
        }
        let attr = marks[0].1;
        self.check_trait(item, &docs, "module");

        let mut name = item.ident.to_string();
        let mut kind = None;
        let mut platforms = None;
        let mut problems = Vec::new();
        let parsed = attr.parse_nested_meta(|meta| {
            if meta.path.is_ident("name") {
                name = meta.value()?.parse::<syn::LitStr>()?.value();
            } else if meta.path.is_ident("kind") {
                let value = meta.value()?.parse::<syn::LitStr>()?;
                kind = match value.value().as_str() {
                    "rust" => Some(ModuleKind::Rust),
                    "platform" => Some(ModuleKind::Platform),
                    other => {
                        problems.push((
                            value.span(),
                            format!("Unknown module kind `{other}`"),
                            Some("Use `kind = \"rust\"` or `kind = \"platform\"`."),
                        ));
                        None
                    }
                };
            } else if meta.path.is_ident("platforms") {
                platforms = Some(platform_list(&meta, &mut problems)?);
            } else {
                return Err(meta.error("Unknown `#[crosstive::module]` argument"));
            }
            Ok(())
        });
        if let Err(error) = parsed {
            self.error(error.span(), error.to_string(), None);
        }
        for (span, message, help) in problems {
            self.error(span, message, help);
        }
        let Some(kind) = kind else {
            self.error(
                attr.span(),
                "`#[crosstive::module]` needs a `kind`",
                Some("Use `kind = \"rust\"` or `kind = \"platform\"`."),
            );
            return;
        };
        if !is_pascal_case(&name) {
            self.error(
                attr.span(),
                format!("Module name `{name}` must be PascalCase"),
                None,
            );
        }
        if item.ident != name.as_str() {
            self.error(
                attr.span(),
                format!(
                    "Module name `{name}` must match the trait name `{}`",
                    item.ident
                ),
                Some("Generated code refers to the trait by the module name."),
            );
        }
        let platforms =
            platforms.unwrap_or_else(|| PLATFORMS.iter().map(|p| p.id.to_owned()).collect());

        let mut members = Vec::new();
        let mut seen = BTreeSet::new();
        for trait_item in &item.items {
            let syn::TraitItem::Fn(function) = trait_item else {
                self.error(
                    trait_item.span(),
                    "A module trait holds functions only",
                    None,
                );
                continue;
            };
            if let Some(member) = self.member(function, &platforms) {
                if member.kind == MemberKind::Event && member.returns == Type::Unit {
                    self.error(
                        function.sig.ident.span(),
                        "An event needs a payload type",
                        Some("Return the value listeners receive: `fn changed(&self) -> Change;`."),
                    );
                }
                if !seen.insert(member.name.clone()) {
                    self.error(
                        function.sig.ident.span(),
                        format!("Member `{}` is declared twice", member.name),
                        None,
                    );
                }
                members.push((member, self.site(function.sig.ident.span())));
            }
        }
        if self.module.is_some() {
            self.error(
                item.ident.span(),
                "A spec crate declares exactly one module",
                None,
            );
            return;
        }
        let site = self.site(item.ident.span());
        let (members, member_sites) = members.into_iter().unzip();
        self.member_sites = member_sites;
        self.module = Some((
            Module {
                ir_version: IR_VERSION,
                name,
                kind,
                platforms,
                docs,
                members,
                views: Vec::new(),
                records: Vec::new(),
                enums: Vec::new(),
                errors: Vec::new(),
            },
            site,
        ));
    }

    /// Checks one view against the rest of the spec and returns it as the IR
    /// holds it.
    fn finish_view(&mut self, mut view: View, site: &Site, module: &Module) -> View {
        let name = view.name.clone();
        if module.kind == ModuleKind::Rust {
            self.error_at(
                site,
                format!("View `{name}` is in a module implemented in Rust"),
                Some("Swift, Kotlin, and TypeScript draw a view: use `kind = \"platform\"`."),
            );
        }
        if self.declared.get(&view.props) != Some(&Declared::Record) {
            self.error_at(
                site,
                format!("`props` of view `{name}` must name a record"),
                Some("Declare it in this spec crate with `#[crosstive::record]`."),
            );
        }
        let handlers: BTreeSet<String> = view.events().map(views::handler_name).collect();
        let fields = self.records.iter().find(|r| r.name == view.props);
        let taken: Vec<String> = fields
            .into_iter()
            .flat_map(|record| &record.fields)
            .map(|field| camel(&field.name))
            .filter(|prop| RESERVED_PROPS.contains(&prop.as_str()) || handlers.contains(prop))
            .collect();
        for prop in taken {
            self.error_at(
                site,
                format!("Prop `{prop}` of view `{name}` is already a prop of its component"),
                Some("Rename the field of the props record."),
            );
        }
        let mut reserved = vec![views::events_type(&view), views::handle_type(&view)];
        reserved.extend(view.events().map(|event| views::event_record(&view, event)));
        if view.events().next().is_some() {
            reserved.push("Broadcast".to_owned());
        }
        for ty in reserved {
            if self.declared.contains_key(&ty) {
                self.error_at(
                    site,
                    format!("Type name `{ty}` is taken by view `{name}`"),
                    Some("Generated code declares a type of that name."),
                );
            }
        }
        if let Some(list) = &view.platforms {
            for id in list.iter().filter(|id| !module.platforms.contains(id)) {
                self.error_at(
                    site,
                    format!("View `{name}` targets `{id}`, which the module does not"),
                    None,
                );
            }
            if *list == module.platforms {
                view.platforms = None;
            }
        }
        view
    }

    fn member(
        &mut self,
        function: &syn::TraitItemFn,
        module_platforms: &[String],
    ) -> Option<Member> {
        let sig = &function.sig;
        let span = sig.ident.span();
        let name = ident_name(&sig.ident);
        let (docs, marks) = self.attributes(&function.attrs);
        self.require_docs(&docs, span, "A member");
        self.check_snake_case(&name, span, "Member");
        self.reject_generics(&sig.generics);
        if let Some(body) = &function.default {
            self.error(
                body.span(),
                "A spec holds declarations only: found a function body",
                Some("End the signature with `;` and move the body to the implementation."),
            );
        }
        if sig.constness.is_some() || sig.abi.is_some() || sig.variadic.is_some() {
            self.error(span, "A member is a plain `fn` or `async fn`", None);
        }

        let mut is_event = false;
        let mut platforms = None;
        let mut requires = Vec::new();
        for (mark, attr) in &marks {
            let mut problems = Vec::new();
            let parsed = match mark.as_str() {
                "event" => {
                    is_event = true;
                    Ok(())
                }
                "platforms" => attr.parse_nested_meta(|meta| {
                    let id = meta.path.require_ident()?.to_string();
                    check_platform(&id, meta.path.span(), &mut problems);
                    platforms.get_or_insert_with(Vec::new).push(id);
                    Ok(())
                }),
                "requires" => attr.parse_nested_meta(|meta| {
                    let id = meta.path.require_ident()?.to_string();
                    check_platform(&id, meta.path.span(), &mut problems);
                    let value = meta.value()?.parse::<syn::LitStr>()?.value();
                    requires.push(Requirement {
                        platform: id,
                        value,
                    });
                    Ok(())
                }),
                _ => {
                    self.error(
                        attr.span(),
                        format!("`#[crosstive::{mark}]` is not a member attribute"),
                        Some("Members take `event`, `platforms(...)`, and `requires(...)`."),
                    );
                    Ok(())
                }
            };
            if let Err(error) = parsed {
                self.error(error.span(), error.to_string(), None);
            }
            for (problem_span, message, help) in problems {
                self.error(problem_span, message, help);
            }
        }
        if let Some(list) = &mut platforms {
            list.sort();
            list.dedup();
            for id in list.iter() {
                if !module_platforms.contains(id) {
                    self.error(
                        span,
                        format!("Member `{name}` targets `{id}`, which the module does not"),
                        None,
                    );
                }
            }
            if list.as_slice() == module_platforms {
                platforms = None;
            }
        }
        requires.sort_by(|a, b| (&a.platform, &a.value).cmp(&(&b.platform, &b.value)));
        self.check_platform_suffix(&name, platforms.as_deref(), span);

        let mut inputs = sig.inputs.iter();
        let receiver_ok = matches!(
            inputs.next(),
            Some(syn::FnArg::Receiver(receiver))
                if receiver.mutability.is_none()
                    && matches!(&receiver.kind, syn::ReceiverKind::Reference(_, None, None))
        );
        if !receiver_ok {
            self.error(span, "A member takes `&self` first", None);
        }
        let mut params = Vec::new();
        let mut seen = BTreeSet::new();
        for input in inputs {
            let syn::FnArg::Typed(typed) = input else {
                continue;
            };
            let syn::Pat::Ident(pattern) = typed.pat.as_ref() else {
                self.error(typed.pat.span(), "A parameter needs a plain name", None);
                continue;
            };
            let param = ident_name(&pattern.ident);
            self.check_snake_case(&param, pattern.ident.span(), "Parameter");
            if !seen.insert(param.clone()) {
                self.error(
                    pattern.ident.span(),
                    format!("Parameter `{param}` is declared twice"),
                    None,
                );
            }
            if let Some(ty) = self.value_type(&typed.ty) {
                params.push(Field {
                    name: param,
                    ty,
                    docs: None,
                });
            }
        }

        let (returns, error) = match &sig.output {
            syn::ReturnType::Default => (Some(Type::Unit), None),
            syn::ReturnType::Type(_, ty) => self.return_type(ty),
        };

        let kind = if is_event {
            if sig.asyncness.is_some() {
                self.error(span, "An event cannot be `async`", None);
            }
            if !params.is_empty() {
                self.error(span, "An event takes no parameters", None);
            }
            if error.is_some() {
                self.error(span, "An event cannot return `Result`", None);
            }
            MemberKind::Event
        } else if sig.asyncness.is_some() {
            MemberKind::Async
        } else {
            MemberKind::Sync
        };

        Some(Member {
            name,
            kind,
            docs,
            params,
            returns: returns?,
            error,
            platforms,
            requires,
        })
    }

    /// A single-platform member carries that platform's suffix, and a member
    /// with a platform suffix targets only that platform.
    fn check_platform_suffix(&mut self, name: &str, platforms: Option<&[String]>, span: Span) {
        let single = match platforms {
            Some([only]) => platform(only),
            _ => None,
        };
        let suffixed = PLATFORMS.iter().find(|p| name.ends_with(p.snake_suffix));
        match (single, suffixed) {
            (Some(target), Some(found)) if target.id == found.id => {}
            (Some(target), _) => self.error(
                span,
                format!(
                    "Member `{name}` runs only on `{}` and must end in `{}`",
                    target.id, target.snake_suffix
                ),
                None,
            ),
            (None, Some(found)) => self.error(
                span,
                format!(
                    "Member `{name}` ends in `{}` but is not limited to `{}`",
                    found.snake_suffix, found.id
                ),
                Some("Add `#[crosstive::platforms(...)]` or drop the suffix."),
            ),
            (None, None) => {}
        }
    }

    fn return_type(&mut self, ty: &syn::Type) -> (Option<Type>, Option<String>) {
        if let syn::Type::Path(path) = ty
            && let Some(last) = path.path.segments.last()
            && last.ident == "Result"
        {
            let arguments = type_arguments(last);
            let [ok, err] = arguments.as_slice() else {
                self.error(
                    ty.span(),
                    "`Result` needs a value type and an error type",
                    None,
                );
                return (None, None);
            };
            let returns = self.any_type(ok, true);
            let error = match err {
                syn::Type::Path(error) if error.path.get_ident().is_some() => {
                    let ident = error.path.get_ident().expect("checked");
                    self.uses.push(NamedUse {
                        name: ident.to_string(),
                        file: self.file.clone(),
                        span: ident.span(),
                        as_error: true,
                    });
                    Some(ident.to_string())
                }
                other => {
                    self.error(
                        other.span(),
                        "The error type must be an enum marked `#[crosstive::error]`",
                        None,
                    );
                    None
                }
            };
            return (returns, error);
        }
        (self.any_type(ty, true), None)
    }

    /// A type in a value position: a parameter or a field.
    fn value_type(&mut self, ty: &syn::Type) -> Option<Type> {
        self.any_type(ty, false)
    }

    fn any_type(&mut self, ty: &syn::Type, allow_unit: bool) -> Option<Type> {
        match ty {
            syn::Type::Tuple(tuple) if tuple.elems.is_empty() => {
                if allow_unit {
                    Some(Type::Unit)
                } else {
                    self.error(ty.span(), "`()` is only valid as a return type", None);
                    None
                }
            }
            syn::Type::Path(path) if path.qself.is_none() => self.path_type(ty, &path.path),
            syn::Type::Reference(reference) => {
                self.error(
                    ty.span(),
                    format!("Unsupported type `{}`", type_text(ty)),
                    Some(&format!(
                        "Use an owned `{}`.",
                        owned_name(&type_text(&reference.elem))
                    )),
                );
                None
            }
            _ => {
                self.error(
                    ty.span(),
                    format!("Unsupported type `{}`", type_text(ty)),
                    Some("See the supported types in specs/module-spec/CONVENTION.md."),
                );
                None
            }
        }
    }

    fn path_type(&mut self, ty: &syn::Type, path: &syn::Path) -> Option<Type> {
        let last = path.segments.last()?;
        let name = last.ident.to_string();
        let arguments = type_arguments(last);
        let scalar = match name.as_str() {
            "bool" => Some(Type::Bool),
            "i8" => Some(Type::I8),
            "i16" => Some(Type::I16),
            "i32" => Some(Type::I32),
            "i64" => Some(Type::I64),
            "u8" => Some(Type::U8),
            "u16" => Some(Type::U16),
            "u32" => Some(Type::U32),
            "u64" => Some(Type::U64),
            "f32" => Some(Type::F32),
            "f64" => Some(Type::F64),
            "String" => Some(Type::String),
            "Json" => Some(Type::Json),
            _ => None,
        };
        if let Some(scalar) = scalar {
            if !arguments.is_empty() {
                self.error(ty.span(), format!("`{name}` takes no type arguments"), None);
            }
            return Some(scalar);
        }
        match (name.as_str(), arguments.as_slice()) {
            ("Vec", [element]) => {
                if is_named(element, "u8") {
                    return Some(Type::Bytes);
                }
                let of = self.value_type(element)?;
                Some(Type::List { of: Box::new(of) })
            }
            ("Option", [inner]) => {
                let of = self.value_type(inner)?;
                if matches!(of, Type::Option { .. }) {
                    self.error(
                        ty.span(),
                        "Nested `Option` is not supported",
                        Some("JavaScript cannot tell `Some(None)` from `None`."),
                    );
                    return None;
                }
                Some(Type::Option { of: Box::new(of) })
            }
            ("HashMap", [key, value]) => {
                if !is_named(key, "String") {
                    self.error(key.span(), "Map keys must be `String`", None);
                }
                let of = self.value_type(value)?;
                Some(Type::Map { of: Box::new(of) })
            }
            ("Vec" | "Option" | "HashMap", _) => {
                self.error(
                    ty.span(),
                    format!("`{name}` has the wrong number of type arguments"),
                    None,
                );
                None
            }
            ("usize" | "isize" | "i128" | "u128", _) => {
                self.error(
                    ty.span(),
                    format!("Unsupported type `{name}`"),
                    Some("Use a fixed-width integer up to 64 bits, such as `u64`."),
                );
                None
            }
            ("Box" | "Rc" | "Arc" | "Cow", [inner]) => {
                self.error(
                    ty.span(),
                    format!("Unsupported type `{}`", type_text(ty)),
                    Some(&format!(
                        "Use an owned `{}`.",
                        owned_name(&type_text(inner))
                    )),
                );
                None
            }
            (_, []) if path.segments.len() == 1 => {
                self.uses.push(NamedUse {
                    name: name.clone(),
                    file: self.file.clone(),
                    span: last.ident.span(),
                    as_error: false,
                });
                // Resolved to a record or an enum in `finish`.
                Some(Type::Record { name })
            }
            _ => {
                self.error(
                    ty.span(),
                    format!("Unsupported type `{}`", type_text(ty)),
                    Some("See the supported types in specs/module-spec/CONVENTION.md."),
                );
                None
            }
        }
    }

    fn check_snake_case(&mut self, name: &str, span: Span, what: &str) {
        if !is_snake_case(name) {
            self.error(
                span,
                format!("{what} name `{name}` must be snake_case"),
                None,
            );
        }
    }

    /// Checks that an item carries exactly the `#[crosstive::expected]` mark.
    fn only_mark(&mut self, marks: &Marks<'_>, expected: &str, span: Span, what: &str) -> bool {
        if matches!(marks.as_slice(), [(name, _)] if name == expected) {
            return true;
        }
        self.error(
            span,
            format!("A {what} in a spec needs exactly `#[crosstive::{expected}]`"),
            None,
        );
        false
    }

    fn finish(mut self) -> Result<Module, Vec<SpecError>> {
        // Resolve named uses now that every declaration is known.
        let uses = std::mem::take(&mut self.uses);
        for named in &uses {
            self.file = named.file.clone();
            match (self.declared.get(&named.name), named.as_error) {
                (Some(Declared::Error), true) | (Some(Declared::Record | Declared::Enum), false) => {}
                (Some(Declared::Error), false) => self.error(
                    named.span,
                    format!("Error type `{}` cannot be used as a value", named.name),
                    Some("Return it through `Result<T, E>`."),
                ),
                (Some(Declared::View), false) => self.error(
                    named.span,
                    format!("View `{}` cannot be used as a value", named.name),
                    None,
                ),
                (Some(_), true) => self.error(
                    named.span,
                    format!("`{}` is not marked `#[crosstive::error]`", named.name),
                    None,
                ),
                (None, _) => self.error(
                    named.span,
                    format!("Unknown type `{}`", named.name),
                    Some("Declare it in this spec crate with `#[crosstive::record]` or `#[crosstive::enumeration]`."),
                ),
            }
        }

        let declared = self.declared.clone();
        let resolve = |ty: &mut Type| resolve_named(ty, &declared);
        let mut records = std::mem::take(&mut self.records);
        let mut enums = std::mem::take(&mut self.enums);
        let mut error_types = std::mem::take(&mut self.error_types);
        for record in &mut records {
            record.fields.iter_mut().for_each(|f| resolve(&mut f.ty));
        }
        for item in enums.iter_mut().chain(&mut error_types) {
            for variant in &mut item.variants {
                variant.fields.iter_mut().for_each(|f| resolve(&mut f.ty));
            }
        }

        if let Some(cycle) = recursive_type(&records, &enums) {
            self.file.clear();
            self.errors.push(SpecError {
                file: "the spec".into(),
                line: 0,
                column: 0,
                message: format!("Type `{cycle}` contains itself"),
                help: Some("Recursive types are not supported.".into()),
            });
        }

        let Some((mut module, module_site)) = self.module.take() else {
            if self.errors.is_empty() {
                self.errors.push(SpecError {
                    file: "the spec".into(),
                    line: 0,
                    column: 0,
                    message: "No `#[crosstive::module]` trait found".into(),
                    help: None,
                });
            }
            return Err(self.errors);
        };
        let found = std::mem::take(&mut self.views);
        if module.members.is_empty() && found.is_empty() {
            self.error_at(&module_site, "A module needs at least one member", None);
        }
        self.records = records;
        for (view, site) in found {
            let view = self.finish_view(view, &site, &module);
            module.views.push(view);
        }
        let rows = module
            .members
            .iter()
            .any(|member| member.kind != MemberKind::Event && is_rows(&member.returns));
        if rows && self.declared.contains_key("Row") {
            self.error_at(
                &module_site,
                "Type name `Row` is taken: a caller names the type of the rows a member returns",
                Some("Rename the type."),
            );
        }
        let records = std::mem::take(&mut self.records);
        let members = module
            .members
            .iter_mut()
            .chain(module.views.iter_mut().flat_map(|view| &mut view.members));
        for member in members {
            member.params.iter_mut().for_each(|p| resolve(&mut p.ty));
            resolve(&mut member.returns);
        }
        let mut taken = generated_names(&module);
        for hidden in views::hidden(&module) {
            for name in names_of(&hidden.member, module.kind) {
                taken.insert(name, "a view of the module".to_owned());
            }
        }
        let mut seen = BTreeSet::new();
        for (member, site) in module.members.iter().zip(&self.member_sites.clone()) {
            // A member declared twice is reported as that.
            if !seen.insert(&member.name) {
                continue;
            }
            let names = names_of(member, module.kind);
            if let Some(owner) = names.iter().find_map(|name| taken.get(name)) {
                let message = format!("Member name `{}` is taken by {owner}", member.name);
                self.error_at(site, message, Some("Rename the member."));
            }
            let owner = match member.kind {
                MemberKind::Event => format!("event `{}`", member.name),
                MemberKind::Sync | MemberKind::Async => format!("member `{}`", member.name),
            };
            for name in names {
                taken.entry(name).or_insert_with(|| owner.clone());
            }
        }
        module.records = records;
        module.enums = enums;
        module.errors = error_types;

        if self.errors.is_empty() {
            Ok(module)
        } else {
            Err(self.errors)
        }
    }
}

/// A name in generated code that only one thing can have.
#[derive(PartialEq, Eq, PartialOrd, Ord)]
enum Taken {
    /// The end of a C symbol, after `cts_<module>_`.
    Symbol(String),
    /// A property of the module in JavaScript.
    Js(String),
    /// A method of the module's Swift and Kotlin class.
    Method(String),
    /// A static of the Rust glue.
    Static(String),
}

/// The names generated code gives `member` in a module of `kind`.
fn names_of(member: &Member, kind: ModuleKind) -> Vec<Taken> {
    let name = &member.name;
    let mut names = vec![Taken::Js(abi::js_name(member))];
    match member.kind {
        MemberKind::Event => {
            names.push(Taken::Symbol(format!("{name}_subscribe")));
            names.push(Taken::Symbol(format!("{name}_unsubscribe")));
            if kind == ModuleKind::Rust {
                names.push(Taken::Static(name.to_ascii_uppercase()));
            }
        }
        MemberKind::Sync | MemberKind::Async => names.push(Taken::Symbol(name.clone())),
    }
    if kind == ModuleKind::Platform {
        names.push(Taken::Method(camel(name)));
    }
    names
}

/// The names the generated code of `module` has beside those of its members.
fn generated_names(module: &Module) -> BTreeMap<Taken, String> {
    let mut symbols = vec!["free"];
    let mut names = Vec::new();
    match module.kind {
        ModuleKind::Rust => {
            symbols.extend(["init", "alloc", "web_done", "web_emit"]);
            names.push(Taken::Static("MODULE".to_owned()));
        }
        ModuleKind::Platform => {
            symbols.extend(["javascript_stopped", "launch"]);
            names.push(Taken::Method("javaScriptStopped".to_owned()));
        }
    }
    if !module.views.is_empty() {
        symbols.extend(["view_attach", "view_detach"]);
    }
    names.extend(
        symbols
            .into_iter()
            .map(|symbol| Taken::Symbol(symbol.to_owned())),
    );
    names
        .into_iter()
        .map(|name| (name, "the generated bridge".to_owned()))
        .collect()
}

type Marks<'a> = Vec<(String, &'a syn::Attribute)>;
type Problem = (Span, String, Option<&'static str>);

fn platform_list(
    meta: &syn::meta::ParseNestedMeta<'_>,
    problems: &mut Vec<Problem>,
) -> syn::Result<Vec<String>> {
    let mut list = Vec::new();
    meta.parse_nested_meta(|inner| {
        let id = inner.path.require_ident()?.to_string();
        check_platform(&id, inner.path.span(), problems);
        list.push(id);
        Ok(())
    })?;
    list.sort();
    list.dedup();
    Ok(list)
}

fn check_platform(id: &str, span: Span, problems: &mut Vec<Problem>) {
    if platform(id).is_none() {
        problems.push((span, format!("Unknown platform `{id}`"), None));
    }
}

/// Rewrites `Record { name }` placeholders that name an enum.
fn resolve_named(ty: &mut Type, declared: &BTreeMap<String, Declared>) {
    match ty {
        Type::Record { name } if declared.get(name.as_str()) == Some(&Declared::Enum) => {
            *ty = Type::Enum {
                name: std::mem::take(name),
            };
        }
        Type::Option { of } | Type::List { of } | Type::Map { of } => resolve_named(of, declared),
        _ => {}
    }
}

/// Returns the name of a record or enum that contains itself, if any.
fn recursive_type(records: &[Record], enums: &[Enum]) -> Option<String> {
    fn named(ty: &Type, out: &mut Vec<String>) {
        match ty {
            Type::Record { name } | Type::Enum { name } => out.push(name.clone()),
            Type::Option { of } | Type::List { of } | Type::Map { of } => named(of, out),
            _ => {}
        }
    }
    let mut edges: BTreeMap<String, Vec<String>> = BTreeMap::new();
    for record in records {
        let out = edges.entry(record.name.clone()).or_default();
        record.fields.iter().for_each(|f| named(&f.ty, out));
    }
    for item in enums {
        let out = edges.entry(item.name.clone()).or_default();
        for variant in &item.variants {
            variant.fields.iter().for_each(|f| named(&f.ty, out));
        }
    }
    fn reaches(
        from: &str,
        target: &str,
        edges: &BTreeMap<String, Vec<String>>,
        seen: &mut BTreeSet<String>,
    ) -> bool {
        let Some(next) = edges.get(from) else {
            return false;
        };
        next.iter().any(|name| {
            name == target || (seen.insert(name.clone()) && reaches(name, target, edges, seen))
        })
    }
    edges
        .keys()
        .find(|name| reaches(name, name, &edges, &mut BTreeSet::new()))
        .cloned()
}

fn type_arguments(segment: &syn::PathSegment) -> Vec<&syn::Type> {
    match &segment.arguments {
        syn::PathArguments::AngleBracketed(arguments) => arguments
            .args
            .iter()
            .filter_map(|argument| match argument {
                syn::GenericArgument::Type(ty) => Some(ty),
                _ => None,
            })
            .collect(),
        _ => Vec::new(),
    }
}

fn is_named(ty: &syn::Type, name: &str) -> bool {
    matches!(ty, syn::Type::Path(path) if path.qself.is_none()
        && path.path.segments.last().is_some_and(|s| s.ident == name && s.arguments.is_none()))
}

/// Source text of a type without the spaces `TokenStream` printing adds.
fn type_text(ty: &syn::Type) -> String {
    let mut text = String::new();
    let tokens = ty.span().source_text().unwrap_or_default();
    for part in tokens.split_whitespace() {
        text.push_str(part);
    }
    if text.is_empty() {
        "this type".into()
    } else {
        text.replace("&mut", "&mut ").replace(',', ", ")
    }
}

/// The owned type to suggest in place of a borrowed or boxed one.
fn owned_name(inner: &str) -> String {
    match inner {
        "str" => "String".into(),
        "[u8]" => "Vec<u8>".into(),
        other => other.to_owned(),
    }
}

fn ident_name(ident: &syn::Ident) -> String {
    let name = ident.to_string();
    name.strip_prefix("r#").unwrap_or(&name).to_owned()
}

fn is_snake_case(name: &str) -> bool {
    !name.is_empty()
        && name.starts_with(|c: char| c.is_ascii_lowercase())
        && !name.ends_with('_')
        && !name.contains("__")
        && name
            .chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_')
}

fn is_pascal_case(name: &str) -> bool {
    name.starts_with(|c: char| c.is_ascii_uppercase())
        && name.chars().all(|c| c.is_ascii_alphanumeric())
}

fn describe(item: &syn::Item) -> &'static str {
    match item {
        syn::Item::Fn(_) => "a function",
        syn::Item::Impl(_) => "an `impl` block",
        syn::Item::Macro(_) => "a macro",
        syn::Item::Const(_) => "a constant",
        syn::Item::Static(_) => "a static",
        syn::Item::Type(_) => "a type alias",
        syn::Item::Mod(_) => "an inline module",
        syn::Item::Union(_) => "a union",
        syn::Item::ExternCrate(_) => "an `extern crate`",
        syn::Item::ForeignMod(_) => "an `extern` block",
        syn::Item::TraitAlias(_) => "a trait alias",
        _ => "an unsupported item",
    }
}
