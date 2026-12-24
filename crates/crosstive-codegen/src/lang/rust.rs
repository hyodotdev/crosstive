//! Rust plugin: the glue that implements a Rust module's C ABI over its
//! spec trait. `crosstive::glue!()` includes the file into the
//! implementation crate.

use std::fmt::Write;

use crosstive_ir::{Enum, Field, Member, MemberKind, Module, ModuleKind, Type};

use super::Generate;
use crate::abi::{Pass, pass, prefix, symbol};
use crate::names::snake;
use crate::{GENERATED_NOTICE, Output, manifest};

pub struct Rust;

fn scalar(ty: &Type) -> &'static str {
    match ty {
        Type::Bool => "bool",
        Type::I8 => "i8",
        Type::I16 => "i16",
        Type::I32 => "i32",
        Type::I64 => "i64",
        Type::U8 => "u8",
        Type::U16 => "u16",
        Type::U32 => "u32",
        Type::U64 => "u64",
        Type::F32 => "f32",
        Type::F64 => "f64",
        other => unreachable!("`{other:?}` is not a scalar"),
    }
}

/// Statement that writes `value`, an expression of type `&T`, to `w`.
fn write(ty: &Type, value: &str) -> String {
    match ty {
        Type::Unit => String::new(),
        Type::String => format!("w.string({value})"),
        Type::Bytes => format!("w.bytes({value})"),
        Type::Json => format!("w.json({value})"),
        Type::Option { of } => format!("w.option({value}, |w, item| {{ {}; }})", write(of, "item")),
        Type::List { of } => format!("w.list({value}, |w, item| {{ {}; }})", write(of, "item")),
        Type::Map { of } => format!("w.map({value}, |w, item| {{ {}; }})", write(of, "item")),
        Type::Record { name } | Type::Enum { name } => {
            format!("write_{}(w, {value})", snake(name))
        }
        scalar_type => {
            let copied = value
                .strip_prefix('&')
                .map_or_else(|| format!("*{value}"), str::to_owned);
            format!("w.{}({copied})", scalar(scalar_type))
        }
    }
}

/// Expression of type `wire::Result<T>` that reads a value from `r`.
fn read(ty: &Type) -> String {
    match ty {
        Type::Unit => "Ok(())".into(),
        Type::String => "r.string()".into(),
        Type::Bytes => "r.bytes()".into(),
        Type::Json => "r.json()".into(),
        Type::Option { of } => format!("r.option(|r| {})", read(of)),
        Type::List { of } => format!("r.list(|r| {})", read(of)),
        Type::Map { of } => format!("r.map(|r| {})", read(of)),
        Type::Record { name } | Type::Enum { name } => format!("read_{}(r)", snake(name)),
        scalar_type => format!("r.{}()", scalar(scalar_type)),
    }
}

fn record_codec(out: &mut String, name: &str, fields: &[Field]) {
    let function = snake(name);
    writeln!(
        out,
        "fn write_{function}(w: &mut wire::Writer, value: &{name}) {{"
    )
    .unwrap();
    for field in fields {
        let value = format!("&value.{}", field.name);
        writeln!(out, "    {};", write(&field.ty, &value)).unwrap();
    }
    out.push_str("}\n\n");
    writeln!(
        out,
        "fn read_{function}(r: &mut wire::Reader<'_>) -> wire::Result<{name}> {{"
    )
    .unwrap();
    writeln!(out, "    Ok({name} {{").unwrap();
    for field in fields {
        writeln!(out, "        {}: {}?,", field.name, read(&field.ty)).unwrap();
    }
    out.push_str("    })\n}\n\n");
}

fn enum_codec(out: &mut String, item: &Enum) {
    let name = &item.name;
    let function = snake(name);
    writeln!(
        out,
        "fn write_{function}(w: &mut wire::Writer, value: &{name}) {{\n    match value {{"
    )
    .unwrap();
    for (index, variant) in item.variants.iter().enumerate() {
        let variant_name = &variant.name;
        if variant.fields.is_empty() {
            writeln!(out, "        {name}::{variant_name} => w.u32({index}),").unwrap();
            continue;
        }
        let bindings: Vec<&str> = variant.fields.iter().map(|f| f.name.as_str()).collect();
        writeln!(
            out,
            "        {name}::{variant_name} {{ {} }} => {{\n            w.u32({index});",
            bindings.join(", ")
        )
        .unwrap();
        for field in &variant.fields {
            writeln!(out, "            {};", write(&field.ty, &field.name)).unwrap();
        }
        out.push_str("        }\n");
    }
    out.push_str("    }\n}\n\n");

    writeln!(
        out,
        "fn read_{function}(r: &mut wire::Reader<'_>) -> wire::Result<{name}> {{\n    Ok(match r.u32()? {{"
    )
    .unwrap();
    for (index, variant) in item.variants.iter().enumerate() {
        let variant_name = &variant.name;
        if variant.fields.is_empty() {
            writeln!(out, "        {index} => {name}::{variant_name},").unwrap();
            continue;
        }
        writeln!(out, "        {index} => {name}::{variant_name} {{").unwrap();
        for field in &variant.fields {
            writeln!(out, "            {}: {}?,", field.name, read(&field.ty)).unwrap();
        }
        out.push_str("        },\n");
    }
    writeln!(
        out,
        "        _ => return Err(wire::WireError(\"unknown `{name}` variant\")),\n    }})\n}}\n"
    )
    .unwrap();
}

/// C parameters of the member's arguments, and the expression that turns
/// each into an owned value. A fallible expression ends in `?`.
fn arguments(member: &Member) -> (Vec<String>, Vec<String>) {
    let mut params = Vec::new();
    let mut values = Vec::new();
    for (index, param) in member.params.iter().enumerate() {
        let slice = format!("a{index}: *const u8, a{index}_len: usize");
        match pass(&param.ty) {
            Pass::Scalar => {
                params.push(format!("a{index}: {}", scalar(&param.ty)));
                values.push(format!("a{index}"));
            }
            Pass::Text => {
                params.push(slice);
                values.push(format!("abi::string(a{index}, a{index}_len)?"));
            }
            Pass::Bytes => {
                params.push(slice);
                values.push(format!("abi::bytes(a{index}, a{index}_len)"));
            }
            Pass::Wire => {
                params.push(slice);
                values.push(format!(
                    "abi::decode(a{index}, a{index}_len, |r| {})?",
                    read(&param.ty)
                ));
            }
            Pass::Nothing => unreachable!("a parameter has a value"),
        }
    }
    (params, values)
}

/// Expression that wire-encodes `value`, an owned result, into a `Vec<u8>`.
fn encode(ty: &Type) -> String {
    match ty {
        Type::Unit => "Vec::new()".into(),
        ty => format!("abi::encode(|w| {{ {}; }})", write(ty, "&value")),
    }
}

fn error_failure(member: &Member) -> String {
    let error = member.error.as_ref().expect("a fallible member");
    format!(
        "abi::Failure::Module(abi::encode(|w| write_{}(w, &error)))",
        snake(error)
    )
}

fn call(module: &Module, member: &Member) -> String {
    let args: Vec<String> = (0..member.params.len())
        .map(|index| format!(", a{index}"))
        .collect();
    format!(
        "spec::{}::{}(module{})",
        module.name,
        member.name,
        args.concat()
    )
}

const ERROR_OUT: &str = "error: *mut *mut u8, error_len: *mut usize";

fn sync_member(out: &mut String, module: &Module, member: &Member) {
    let (mut params, values) = arguments(member);
    let result = pass(&member.returns);
    match result {
        Pass::Nothing => {}
        Pass::Scalar => params.push(format!("out: *mut {}", scalar(&member.returns))),
        _ => params.push("out: *mut *mut u8, out_len: *mut usize".into()),
    }
    params.push(ERROR_OUT.into());
    writeln!(
        out,
        "#[unsafe(no_mangle)]\npub unsafe extern \"C\" fn {}({}) -> i32 {{\n    unsafe {{\n        abi::sync(error, error_len, || {{",
        symbol(module, member),
        params.join(", ")
    )
    .unwrap();
    out.push_str("            let module = MODULE.get()?;\n");
    for (index, value) in values.iter().enumerate() {
        // A scalar is already the value.
        if value != &format!("a{index}") {
            writeln!(out, "            let a{index} = {value};").unwrap();
        }
    }
    let call = call(module, member);
    if member.error.is_some() {
        writeln!(
            out,
            "            let value = {call}.map_err(|error| {})?;",
            error_failure(member)
        )
        .unwrap();
    } else {
        writeln!(out, "            let value = {call};").unwrap();
    }
    match result {
        Pass::Nothing => out.push_str("            let () = value;\n"),
        Pass::Scalar => out.push_str("            out.write(value);\n"),
        Pass::Text => out.push_str("            abi::give(value.into_bytes(), out, out_len);\n"),
        Pass::Bytes => out.push_str("            abi::give(value, out, out_len);\n"),
        Pass::Wire => writeln!(
            out,
            "            abi::give({}, out, out_len);",
            encode(&member.returns)
        )
        .unwrap(),
    }
    out.push_str("            Ok(())\n        })\n    }\n}\n\n");
}

fn async_member(out: &mut String, module: &Module, member: &Member) {
    let (mut params, values) = arguments(member);
    params.push("context: *mut c_void, done: abi::Done".into());
    let names: Vec<String> = (0..member.params.len())
        .map(|index| format!("a{index}"))
        .collect();
    let tuple = |items: &[String]| match items {
        [] => "()".to_owned(),
        [one] => format!("({one},)"),
        many => format!("({})", many.join(", ")),
    };
    writeln!(
        out,
        "#[unsafe(no_mangle)]\npub unsafe extern \"C\" fn {}({}) {{\n    unsafe {{",
        symbol(module, member),
        params.join(", ")
    )
    .unwrap();
    writeln!(
        out,
        "        let args: Result<_, abi::Failure> = (|| Ok({}))();",
        tuple(&values)
    )
    .unwrap();
    writeln!(
        out,
        "        abi::spawn(context, done, args, |{}| async move {{",
        tuple(&names)
    )
    .unwrap();
    out.push_str("            let module = MODULE.get()?;\n");
    let call = call(module, member);
    if member.error.is_some() {
        writeln!(
            out,
            "            let value = {call}.await.map_err(|error| {})?;",
            error_failure(member)
        )
        .unwrap();
    } else {
        writeln!(out, "            let value = {call}.await;").unwrap();
    }
    if pass(&member.returns) == Pass::Nothing {
        out.push_str("            let () = value;\n");
    }
    writeln!(out, "            Ok({})", encode(&member.returns)).unwrap();
    out.push_str("        });\n    }\n}\n\n");
}

fn event_member(out: &mut String, module: &Module, member: &Member) {
    let symbol = symbol(module, member);
    let events = member.name.to_ascii_uppercase();
    writeln!(out, "static {events}: abi::Events = abi::Events::new();\n").unwrap();
    writeln!(
        out,
        "#[unsafe(no_mangle)]\npub unsafe extern \"C\" fn {symbol}_subscribe(context: *mut c_void, emit: abi::Emit, {ERROR_OUT}) -> i32 {{\n    unsafe {{\n        \
         {events}.subscribe(context, error, error_len, || {{\n            \
         let module = MODULE.get()?;\n            \
         let sink = abi::Sink::new(context, emit);\n            \
         Ok(spec::{}::{}(module, Emitter::new(move |value| sink.send({}))))\n        \
         }})\n    }}\n}}\n",
        module.name,
        member.name,
        encode(&member.returns)
    )
    .unwrap();
    writeln!(
        out,
        "#[unsafe(no_mangle)]\npub extern \"C\" fn {symbol}_unsubscribe(context: *mut c_void) {{\n    {events}.unsubscribe(context);\n}}\n"
    )
    .unwrap();
}

fn glue(module: &Module) -> String {
    let prefix = prefix(module);
    let mut out = String::new();
    writeln!(out, "// {GENERATED_NOTICE}").unwrap();
    writeln!(
        out,
        "//\n// Implements the C ABI in `generated/c/{prefix}.h` over `crate::Implementation`.\n"
    )
    .unwrap();
    out.push_str(
        "use std::ffi::c_void;\n\n\
         use crosstive::Emitter;\n\
         use crosstive::__private::{abi, wire};\n\n\
         use crate::Implementation;\n\
         use crate::spec::{self, *};\n\n\
         static MODULE: abi::Slot<Implementation> = abi::Slot::new();\n\n",
    );
    for record in &module.records {
        record_codec(&mut out, &record.name, &record.fields);
    }
    for item in module.enums.iter().chain(&module.errors) {
        enum_codec(&mut out, item);
    }
    writeln!(
        out,
        "#[unsafe(no_mangle)]\npub unsafe extern \"C\" fn {prefix}_init(data_dir: *const u8, data_dir_len: usize, cache_dir: *const u8, cache_dir_len: usize) {{\n    \
         MODULE.init(unsafe {{ abi::context(data_dir, data_dir_len, cache_dir, cache_dir_len) }});\n}}\n"
    )
    .unwrap();
    writeln!(
        out,
        "#[unsafe(no_mangle)]\npub unsafe extern \"C\" fn {prefix}_free(data: *mut u8, size: usize) {{\n    \
         unsafe {{ abi::free(data, size) }};\n}}\n"
    )
    .unwrap();
    // The web host fills argument memory and passes callbacks as pointers it
    // gets from the module; see `crosstive_runtime::web`.
    for (name, returns, body) in [
        ("alloc(size: usize)", "*mut u8", "web::alloc(size)"),
        ("web_done()", "abi::Done", "web::DONE"),
        ("web_emit()", "abi::Emit", "web::EMIT"),
    ] {
        writeln!(
            out,
            "#[cfg(target_family = \"wasm\")]\n#[unsafe(no_mangle)]\npub extern \"C\" fn {prefix}_{name} -> {returns} {{\n    \
             crosstive::__private::{body}\n}}\n"
        )
        .unwrap();
    }
    for member in &module.members {
        match member.kind {
            MemberKind::Sync => sync_member(&mut out, module, member),
            MemberKind::Async => async_member(&mut out, module, member),
            MemberKind::Event => event_member(&mut out, module, member),
        }
    }
    out.truncate(out.trim_end().len());
    out.push('\n');
    out
}

impl Generate for Rust {
    fn id(&self) -> &'static str {
        "rust"
    }

    fn generate(&self, module: &Module) -> Vec<Output> {
        if module.kind != ModuleKind::Rust {
            return Vec::new();
        }
        vec![Output {
            path: manifest::RUST_GLUE.to_owned(),
            content: glue(module),
        }]
    }
}
