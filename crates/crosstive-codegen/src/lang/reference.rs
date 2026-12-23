//! API reference plugin: the module's API in TypeScript terms as Markdown,
//! for the documentation site and for anyone reading the installed package.

use std::fmt::Write;

use crosstive_ir::{Enum, Field, Member, MemberKind, Module, Type, View, platform};

use super::ts::TypeScript;
use super::{Generate, Language};
use crate::names::kebab;
use crate::views::handler_name;
use crate::{GENERATED_NOTICE, Output, doc_names, manifest};

pub struct Reference;

impl Generate for Reference {
    fn id(&self) -> &'static str {
        "reference"
    }

    fn generate(&self, module: &Module) -> Vec<Output> {
        vec![Output {
            path: manifest::API_REFERENCE.to_owned(),
            content: render(&doc_names::for_javascript(module)),
        }]
    }
}

/// Text for a table cell: one line, with `|` escaped.
fn cell(docs: Option<&str>) -> String {
    docs.unwrap_or_default()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .replace('|', "\\|")
}

/// Rows of `| name | type | description |` for record or variant fields.
fn field_rows(out: &mut String, fields: &[Field]) {
    for field in fields {
        writeln!(
            out,
            "| `{}` | `{}` | {} |",
            TypeScript.field_name(&field.name),
            TypeScript.map_type(&field.ty).replace('|', "\\|"),
            cell(field.docs.as_deref())
        )
        .unwrap();
    }
}

fn member(out: &mut String, module: &Module, member: &Member) {
    let signature = TypeScript.signature(module, member);
    // The name alone: a member whose rows the caller types has `<Row = …>` after it.
    let name = signature.split(['(', '<']).next().unwrap_or_default();
    writeln!(out, "#### `{name}`\n").unwrap();
    writeln!(out, "```ts\n{}.{signature}\n```\n", module.name).unwrap();
    if let Some(docs) = &member.docs {
        writeln!(out, "{docs}\n").unwrap();
    }
    if let Some(error) = &member.error {
        writeln!(
            out,
            "Throws [`{error}`](#{}).\n",
            error.to_ascii_lowercase()
        )
        .unwrap();
    }
    if let Some(availability) = TypeScript::availability(module, member) {
        writeln!(out, "{availability}\n").unwrap();
    }
    if !member.requires.is_empty() {
        let needs: Vec<String> = member
            .requires
            .iter()
            .map(|requirement| {
                let name = platform(&requirement.platform)
                    .map_or(requirement.platform.as_str(), |p| p.display_name);
                format!("`{}` on {name}", requirement.value)
            })
            .collect();
        writeln!(out, "Requires {}.\n", needs.join(" and ")).unwrap();
    }
}

fn members(out: &mut String, module: &Module, title: &str, event: bool) {
    let listed: Vec<&Member> = module
        .members
        .iter()
        .filter(|member| (member.kind == MemberKind::Event) == event)
        .collect();
    if listed.is_empty() {
        return;
    }
    writeln!(out, "### {title}\n").unwrap();
    for item in listed {
        member(out, module, item);
    }
}

/// An enum's values, or an error's codes, as a table.
fn variants(out: &mut String, item: &Enum, column: &str) {
    let has_fields = item.variants.iter().any(|v| !v.fields.is_empty());
    if has_fields {
        writeln!(
            out,
            "| {column} | Fields | Description |\n| --- | --- | --- |"
        )
        .unwrap();
    } else {
        writeln!(out, "| {column} | Description |\n| --- | --- |").unwrap();
    }
    for variant in &item.variants {
        let tag = kebab(&variant.name);
        if has_fields {
            let fields: Vec<String> = variant
                .fields
                .iter()
                .map(|field| {
                    format!(
                        "`{}: {}`",
                        TypeScript.field_name(&field.name),
                        TypeScript.map_type(&field.ty).replace('|', "\\|")
                    )
                })
                .collect();
            writeln!(
                out,
                "| `{tag}` | {} | {} |",
                fields.join(", "),
                cell(variant.docs.as_deref())
            )
            .unwrap();
        } else {
            writeln!(out, "| `{tag}` | {} |", cell(variant.docs.as_deref())).unwrap();
        }
    }
    out.push('\n');
}

/// One view: its props, then its commands and events.
fn view(out: &mut String, module: &Module, view: &View) {
    let name = &view.name;
    writeln!(out, "#### `{name}`\n").unwrap();
    if let Some(docs) = &view.docs {
        writeln!(out, "{docs}\n").unwrap();
    }
    if let Some(availability) = TypeScript::view_availability(module, view) {
        writeln!(out, "{availability}\n").unwrap();
    }
    writeln!(
        out,
        "It also takes the props of React Native's `View`, and its size comes from\n`style`.\n"
    )
    .unwrap();
    writeln!(out, "| Prop | Type | Description |\n| --- | --- | --- |").unwrap();
    for field in module
        .record(&view.props)
        .into_iter()
        .flat_map(|r| &r.fields)
    {
        let optional = matches!(field.ty, Type::Option { .. });
        writeln!(
            out,
            "| `{}{}` | `{}` | {} |",
            TypeScript.field_name(&field.name),
            if optional { "?" } else { "" },
            TypeScript.map_type(&field.ty).replace('|', "\\|"),
            cell(field.docs.as_deref())
        )
        .unwrap();
    }
    for event in view.events() {
        writeln!(
            out,
            "| `{}?` | `{}` | {} |",
            handler_name(event),
            TypeScript.handler_type(event).replace('|', "\\|"),
            cell(event.docs.as_deref())
        )
        .unwrap();
    }
    out.push('\n');
    let commands: Vec<&Member> = view.commands().collect();
    if commands.is_empty() {
        return;
    }
    writeln!(out, "A `ref` to it holds:\n").unwrap();
    for command in commands {
        writeln!(
            out,
            "```ts\nref.current.{}\n```\n",
            TypeScript.command(module, command)
        )
        .unwrap();
        if let Some(docs) = &command.docs {
            writeln!(out, "{docs}\n").unwrap();
        }
    }
}

fn render(module: &Module) -> String {
    let mut out = String::new();
    writeln!(out, "<!-- {GENERATED_NOTICE} -->\n").unwrap();
    writeln!(out, "## API reference\n").unwrap();

    if !module.views.is_empty() {
        writeln!(out, "### Views\n").unwrap();
    }
    for item in &module.views {
        view(&mut out, module, item);
    }
    members(&mut out, module, "Methods", false);
    members(&mut out, module, "Events", true);

    if !module.records.is_empty() || !module.enums.is_empty() {
        writeln!(out, "### Types\n").unwrap();
    }
    for record in &module.records {
        writeln!(out, "#### `{}`\n", record.name).unwrap();
        if let Some(docs) = &record.docs {
            writeln!(out, "{docs}\n").unwrap();
        }
        writeln!(out, "| Field | Type | Description |\n| --- | --- | --- |").unwrap();
        field_rows(&mut out, &record.fields);
        out.push('\n');
    }
    for item in &module.enums {
        writeln!(out, "#### `{}`\n", item.name).unwrap();
        if let Some(docs) = &item.docs {
            writeln!(out, "{docs}\n").unwrap();
        }
        let column = if item.is_plain() { "Value" } else { "`type`" };
        variants(&mut out, item, column);
    }

    if !module.errors.is_empty() {
        writeln!(out, "### Errors\n").unwrap();
    }
    for item in &module.errors {
        writeln!(out, "#### `{}`\n", item.name).unwrap();
        if let Some(docs) = &item.docs {
            writeln!(out, "{docs}\n").unwrap();
        }
        variants(&mut out, item, "`code`");
    }
    out.trim_end().to_owned() + "\n"
}
