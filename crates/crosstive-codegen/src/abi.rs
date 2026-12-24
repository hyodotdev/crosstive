//! The shape of a module's C ABI, shared by every plugin that writes or
//! calls it. `packages/core/cpp/crosstive/Runtime.h` documents the contract.

use crosstive_ir::{Field, Member, MemberKind, Module, PLATFORMS, Platform, Type};

use crate::names::{camel, pascal, snake};

/// How one value crosses the C boundary.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Pass {
    /// Nothing crosses: a member that returns no value.
    Nothing,
    /// A fixed-width number or `bool`, by value.
    Scalar,
    /// UTF-8 bytes: a pointer and a length.
    Text,
    /// Raw bytes: a pointer and a length.
    Bytes,
    /// Wire-encoded bytes: a pointer and a length.
    Wire,
}

pub fn pass(ty: &Type) -> Pass {
    match ty {
        Type::Unit => Pass::Nothing,
        Type::String => Pass::Text,
        Type::Bytes => Pass::Bytes,
        ty if ty.is_scalar() => Pass::Scalar,
        _ => Pass::Wire,
    }
}

/// How many arguments a call needs. JavaScript may leave out those at the end
/// that are an `Option`, or a record named `options` with only `Option` fields.
/// Any other record is what the call is about, such as the contact to add.
pub fn required_params(module: &Module, member: &Member) -> usize {
    let optional = |param: &Field| match &param.ty {
        Type::Option { .. } => true,
        Type::Record { name } if param.name == "options" => {
            module.record(name).is_some_and(|record| {
                (record.fields.iter()).all(|field| matches!(field.ty, Type::Option { .. }))
            })
        }
        _ => false,
    };
    let last = member.params.iter().rposition(|param| !optional(param));
    last.map_or(0, |index| index + 1)
}

/// Prefix of every symbol a module exports: `cts_kv`.
pub fn prefix(module: &Module) -> String {
    format!("cts_{}", snake(&module.name))
}

/// Symbol of one member: `cts_kv_get`.
pub fn symbol(module: &Module, member: &Member) -> String {
    format!("{}_{}", prefix(module), member.name)
}

/// The name JavaScript calls: `get`, `idfvIOS`, `onBatteryChanged`.
pub fn js_name(member: &Member) -> String {
    match member.kind {
        MemberKind::Event => format!("on{}", pascal(&member.name)),
        MemberKind::Sync | MemberKind::Async => camel(&member.name),
    }
}

/// Name the module registers with React Native: `CrosstiveKv`.
pub fn native_name(module: &Module) -> String {
    format!("Crosstive{}", module.name)
}

/// Whether `member` works on a platform. One the module skips lacks them all.
fn runs(module: &Module, member: &Member, id: &str) -> bool {
    module.platforms.iter().any(|p| p == id) && member.runs_on(id)
}

/// The platforms `member` works on, or `None` when that is every platform.
pub fn limited_to(module: &Module, member: &Member) -> Option<Vec<&'static Platform>> {
    let on: Vec<_> = PLATFORMS
        .iter()
        .filter(|p| runs(module, member, p.id))
        .collect();
    (on.len() < PLATFORMS.len()).then_some(on)
}

/// C preprocessor condition that is true where `member` exists, or `None`
/// when every platform has it.
pub fn platform_condition(module: &Module, member: &Member) -> Option<String> {
    condition(|id| runs(module, member, id))
}

/// C preprocessor condition that is true where `module` is implemented, or
/// `None` when it is on every platform.
pub fn module_condition(module: &Module) -> Option<String> {
    condition(|id| module.platforms.iter().any(|p| p == id))
}

fn condition(runs: impl Fn(&str) -> bool) -> Option<String> {
    if PLATFORMS.iter().all(|p| runs(p.id)) {
        return None;
    }
    let macros: Vec<String> = PLATFORMS
        .iter()
        .filter(|p| runs(p.id))
        .map(|p| format!("CROSSTIVE_PLATFORM_{}", p.id.to_ascii_uppercase()))
        .collect();
    Some(macros.join(" || "))
}
