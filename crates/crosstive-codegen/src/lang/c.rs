//! C plugin: the header that declares a module's C ABI.
//!
//! The ABI is the seam between the shared JSI glue and whatever implements
//! the module on a platform: Rust glue, a Swift bridge, or JNI glue.

use std::fmt::Write;

use crosstive_ir::{Member, MemberKind, Module, ModuleKind, Type};

use super::Generate;
use crate::abi::{Pass, pass, prefix, symbol};
use crate::views::lower;
use crate::{GENERATED_NOTICE, Output, manifest};

pub struct C;

pub(crate) fn scalar(ty: &Type) -> &'static str {
    match ty {
        Type::Bool => "bool",
        Type::I8 => "int8_t",
        Type::I16 => "int16_t",
        Type::I32 => "int32_t",
        Type::I64 => "int64_t",
        Type::U8 => "uint8_t",
        Type::U16 => "uint16_t",
        Type::U32 => "uint32_t",
        Type::U64 => "uint64_t",
        Type::F32 => "float",
        Type::F64 => "double",
        other => unreachable!("`{other:?}` is not a scalar"),
    }
}

const ERROR_OUT: &str = "uint8_t **cts_error, size_t *cts_error_len";

fn params(member: &Member) -> Vec<String> {
    member
        .params
        .iter()
        .map(|param| match pass(&param.ty) {
            Pass::Scalar => format!("{} {}", scalar(&param.ty), param.name),
            _ => format!("const uint8_t *{0}, size_t {0}_len", param.name),
        })
        .collect()
}

fn declaration(module: &Module, member: &Member) -> String {
    let name = symbol(module, member);
    let mut params = params(member);
    match member.kind {
        MemberKind::Sync => {
            match pass(&member.returns) {
                Pass::Nothing => {}
                Pass::Scalar => params.push(format!("{} *cts_out", scalar(&member.returns))),
                _ => params.push("uint8_t **cts_out, size_t *cts_out_len".into()),
            }
            params.push(ERROR_OUT.into());
            format!("int32_t {name}({});\n", params.join(", "))
        }
        MemberKind::Async => {
            params.push("void *cts_context".into());
            params.push(
                "void (*cts_done)(void *context, int32_t status, uint8_t *data, size_t size)"
                    .into(),
            );
            format!("void {name}({});\n", params.join(", "))
        }
        MemberKind::Event => format!(
            "int32_t {name}_subscribe(void *cts_context, void (*cts_emit)(void *context, uint8_t *data, size_t size), {ERROR_OUT});\n\
             void {name}_unsubscribe(void *cts_context);\n"
        ),
    }
}

impl Generate for C {
    fn id(&self) -> &'static str {
        "c"
    }

    fn generate(&self, module: &Module) -> Vec<Output> {
        let module = &lower(module);
        let prefix = prefix(module);
        let mut out = String::new();
        writeln!(out, "// {GENERATED_NOTICE}").unwrap();
        out.push_str(
            "//\n\
             // The C ABI of this module. Whatever implements the module on a platform\n\
             // defines these functions.\n\
             //\n\
             // - A pointer argument is valid only until the call returns.\n\
             // - `cts_out`, `cts_error`, and the `data` of a callback are owned by the\n\
             //   receiver, who returns them through the module's `free` function.\n\
             // - A status is 0 for success, 1 when `cts_error` holds the member's error\n\
             //   in the wire format, and 2 when it holds a UTF-8 message.\n\
             // - A string is UTF-8. A record, enum, option, list, map, or JSON value is in\n\
             //   the wire format. An async result and an event value are always in it.\n\
             #pragma once\n\n\
             #include <stdbool.h>\n\
             #include <stddef.h>\n\
             #include <stdint.h>\n\n\
             #ifdef __cplusplus\n\
             extern \"C\" {\n\
             #endif\n\n",
        );
        if module.kind == ModuleKind::Rust {
            writeln!(
                out,
                "// Tells the module where it may keep files. Call it before any member.\n\
                 void {prefix}_init(const uint8_t *data_dir, size_t data_dir_len, const uint8_t *cache_dir, size_t cache_dir_len);\n"
            )
            .unwrap();
        }
        writeln!(out, "void {prefix}_free(uint8_t *data, size_t size);").unwrap();
        if module.kind == ModuleKind::Platform {
            writeln!(
                out,
                "\n// Tells the module that the JavaScript runtime using it is gone.\n\
                 void {prefix}_javascript_stopped(void);"
            )
            .unwrap();
        }
        for member in &module.members {
            out.push('\n');
            if let Some(platforms) = &member.platforms {
                writeln!(out, "// Defined on {} only.", platforms.join(", ")).unwrap();
            }
            out.push_str(&declaration(module, member));
        }
        out.push_str("\n#ifdef __cplusplus\n}\n#endif\n");
        vec![Output {
            path: manifest::c_header(module),
            content: out,
        }]
    }
}
