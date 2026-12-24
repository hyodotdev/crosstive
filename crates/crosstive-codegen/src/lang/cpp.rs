//! C++ plugin: the JSI module. It converts JavaScript values with the codecs
//! in `crosstive/Runtime.h` and calls the module's C ABI, so the same file
//! compiles on every platform and for every kind of implementation.

use std::fmt::Write;

use crosstive_ir::{Enum, Field, Member, MemberKind, Module, ModuleKind, Record, Type};

use super::Generate;
use super::c::scalar;
use crate::abi::{
    Pass, js_name, module_condition, native_name, pass, platform_condition, prefix,
    required_params, symbol,
};
use crate::names::{camel, kebab, pascal, snake};
use crate::views::{container_name, has_container, lower};
use crate::{GENERATED_NOTICE, Output, manifest};

pub struct Cpp;

/// The codec type for `ty`.
fn codec(ty: &Type) -> String {
    match ty {
        Type::Unit => "crosstive::Unit".into(),
        Type::Bool => "crosstive::Bool".into(),
        Type::I8 => "crosstive::I8".into(),
        Type::I16 => "crosstive::I16".into(),
        Type::I32 => "crosstive::I32".into(),
        Type::I64 => "crosstive::I64".into(),
        Type::U8 => "crosstive::U8".into(),
        Type::U16 => "crosstive::U16".into(),
        Type::U32 => "crosstive::U32".into(),
        Type::U64 => "crosstive::U64".into(),
        Type::F32 => "crosstive::F32".into(),
        Type::F64 => "crosstive::F64".into(),
        Type::String => "crosstive::Str".into(),
        Type::Bytes => "crosstive::Bytes".into(),
        Type::Option { of } => format!("crosstive::Opt<{}>", codec(of)),
        Type::List { of } => format!("crosstive::List<{}>", codec(of)),
        Type::Map { of } => format!("crosstive::Map<{}>", codec(of)),
        Type::Record { name } | Type::Enum { name } => format!("{name}Codec"),
        Type::Json => "crosstive::Json".into(),
    }
}

/// `'a'`, `'a' or 'b'`, `'a', 'b', or 'c'`.
fn one_of(tags: &[String]) -> String {
    let quoted: Vec<String> = tags.iter().map(|tag| format!("'{tag}'")).collect();
    match quoted.as_slice() {
        [] => String::new(),
        [only] => only.clone(),
        [first, second] => format!("{first} or {second}"),
        [rest @ .., last] => format!("{}, or {last}", rest.join(", ")),
    }
}

fn tags(item: &Enum) -> Vec<String> {
    item.variants.iter().map(|v| kebab(&v.name)).collect()
}

const WRITE: &str =
    "(jsi::Runtime &rt, const jsi::Value &value, crosstive::Writer &w, const char *what)";
const READ: &str = "(jsi::Runtime &rt, crosstive::Reader &r)";

fn write_fields(out: &mut String, fields: &[Field], indent: &str) {
    for field in fields {
        let name = camel(&field.name);
        writeln!(
            out,
            "{indent}{}::write(rt, object.getProperty(rt, \"{name}\"), w, \"{name}\");",
            codec(&field.ty)
        )
        .unwrap();
    }
}

fn read_fields(out: &mut String, fields: &[Field], target: &str, indent: &str) {
    for field in fields {
        writeln!(
            out,
            "{indent}{target}.setProperty(rt, \"{}\", {}::read(rt, r));",
            camel(&field.name),
            codec(&field.ty)
        )
        .unwrap();
    }
}

fn record_codec(out: &mut String, record: &Record) {
    let name = &record.name;
    writeln!(out, "void {name}Codec::write{WRITE} {{").unwrap();
    out.push_str("  auto object = crosstive::asObject(rt, value, what);\n");
    write_fields(out, &record.fields, "  ");
    out.push_str("}\n\n");
    writeln!(out, "jsi::Value {name}Codec::read{READ} {{").unwrap();
    out.push_str("  jsi::Object object(rt);\n");
    read_fields(out, &record.fields, "object", "  ");
    out.push_str("  return object;\n}\n\n");
}

fn enum_codec(out: &mut String, item: &Enum) {
    let name = &item.name;
    writeln!(out, "void {name}Codec::write{WRITE} {{").unwrap();
    out.push_str(
        "  auto object = crosstive::asObject(rt, value, what);\n  \
         auto type = object.getProperty(rt, \"type\");\n  \
         std::string tag = type.isString() ? type.getString(rt).utf8(rt) : std::string();\n",
    );
    for (index, variant) in item.variants.iter().enumerate() {
        writeln!(out, "  if (tag == \"{}\") {{", kebab(&variant.name)).unwrap();
        writeln!(out, "    w.put<uint32_t>({index});").unwrap();
        write_fields(out, &variant.fields, "    ");
        out.push_str("    return;\n  }\n");
    }
    writeln!(
        out,
        "  crosstive::typeError(rt, \"an object whose `type` is {}\", what);\n}}\n",
        one_of(&tags(item))
    )
    .unwrap();

    writeln!(out, "jsi::Value {name}Codec::read{READ} {{").unwrap();
    out.push_str("  jsi::Object object(rt);\n  switch (r.take<uint32_t>()) {\n");
    for (index, variant) in item.variants.iter().enumerate() {
        writeln!(out, "    case {index}:").unwrap();
        writeln!(
            out,
            "      object.setProperty(rt, \"type\", jsi::String::createFromAscii(rt, \"{}\"));",
            kebab(&variant.name)
        )
        .unwrap();
        read_fields(out, &variant.fields, "object", "      ");
        out.push_str("      break;\n");
    }
    out.push_str("    default:\n      crosstive::malformed();\n  }\n  return object;\n}\n\n");
}

fn error_codec(out: &mut String, item: &Enum) {
    let name = &item.name;
    writeln!(out, "struct {name}Codec {{").unwrap();
    out.push_str(
        "  [[noreturn]] static void raise(jsi::Runtime &rt, const char *module, crosstive::Reader &r) {\n    \
         jsi::Object fields(rt);\n    switch (r.take<uint32_t>()) {\n",
    );
    for (index, variant) in item.variants.iter().enumerate() {
        writeln!(out, "      case {index}:").unwrap();
        read_fields(out, &variant.fields, "fields", "        ");
        writeln!(
            out,
            "        crosstive::throwError(rt, module, \"{name}\", \"{}\", std::move(fields));",
            kebab(&variant.name)
        )
        .unwrap();
    }
    out.push_str("      default:\n        crosstive::malformed();\n    }\n  }\n};\n\n");
}

fn error_codec_name(member: &Member) -> String {
    member.error.as_ref().map_or_else(
        || "crosstive::NoError".into(),
        |name| format!("{name}Codec"),
    )
}

/// Statements that convert the arguments, and the C arguments they become.
fn arguments(module: &Module, member: &Member) -> (String, Vec<String>) {
    let mut setup = String::new();
    let mut call = Vec::new();
    let required = required_params(module, member);
    for (index, param) in member.params.iter().enumerate() {
        let name = camel(&param.name);
        let arg = match &param.ty {
            _ if index < required => format!("args[{index}]"),
            Type::Record { .. } => format!("crosstive::optionsArg(rt, args, count, {index})"),
            _ => format!("crosstive::optionalArg(rt, args, count, {index})"),
        };
        let from_js = format!(
            "{}::fromJs(rt, args[{index}], \"{name}\")",
            codec(&param.ty)
        );
        match pass(&param.ty) {
            Pass::Scalar => {
                writeln!(setup, "  auto a{index} = {from_js};").unwrap();
                call.push(format!("a{index}"));
            }
            Pass::Text => {
                writeln!(setup, "  std::string a{index} = {from_js};").unwrap();
                call.push(format!("crosstive::utf8(a{index}), a{index}.size()"));
            }
            Pass::Bytes => {
                writeln!(
                    setup,
                    "  crosstive::BytesArgument a{index}(rt, args[{index}], \"{name}\");"
                )
                .unwrap();
                call.push(format!("a{index}.view.data, a{index}.view.size"));
            }
            Pass::Wire => {
                writeln!(setup, "  crosstive::Writer a{index};").unwrap();
                writeln!(
                    setup,
                    "  {}::write(rt, {arg}, a{index}, \"{name}\");",
                    codec(&param.ty)
                )
                .unwrap();
                call.push(format!("a{index}.data(), a{index}.size()"));
            }
            Pass::Nothing => unreachable!("a parameter has a value"),
        }
    }
    (setup, call)
}

fn member_body(module: &Module, member: &Member) -> String {
    let symbol = symbol(module, member);
    let js_name = js_name(member);
    let mut out = String::new();
    if member.kind == MemberKind::Event {
        writeln!(
            out,
            "  crosstive::requireArgs(rt, count, 1, \"{}.{js_name}\");",
            module.name
        )
        .unwrap();
        if module.kind == ModuleKind::Rust {
            out.push_str("  init();\n");
        }
        writeln!(
            out,
            "  auto &module = static_cast<{} &>(turboModule);",
            native_name(module)
        )
        .unwrap();
        writeln!(
            out,
            "  return module.events->{}.add(rt, module.invoker(), args[0]);",
            camel(&member.name)
        )
        .unwrap();
        return out;
    }

    writeln!(
        out,
        "  crosstive::requireArgs(rt, count, {}, \"{}.{js_name}\");",
        required_params(module, member),
        module.name
    )
    .unwrap();
    if module.kind == ModuleKind::Rust {
        out.push_str("  init();\n");
    }
    let (setup, mut call) = arguments(module, member);
    out.push_str(&setup);
    let errors = error_codec_name(member);
    let returns = codec(&member.returns);

    if member.kind == MemberKind::Async {
        call.push("context".into());
        call.push(format!("&crosstive::complete<Abi, {returns}, {errors}>"));
        out.push_str(
            "  auto &invoker = static_cast<crosstive::Module &>(turboModule).invoker();\n  \
             return crosstive::promise(rt, invoker, [&](void *context) {\n",
        );
        writeln!(out, "    {symbol}({});\n  }});", call.join(", ")).unwrap();
        return out;
    }

    let result = pass(&member.returns);
    match result {
        Pass::Nothing => {}
        Pass::Scalar => {
            writeln!(out, "  {} out{{}};", scalar(&member.returns)).unwrap();
            call.push("&out".into());
        }
        _ => {
            out.push_str("  crosstive::Owned out(Abi::free);\n");
            call.push("out.ptr(), out.len()".into());
        }
    }
    out.push_str("  crosstive::Owned error(Abi::free);\n");
    call.push("error.ptr(), error.len()".into());
    writeln!(out, "  int32_t status = {symbol}({});", call.join(", ")).unwrap();
    writeln!(
        out,
        "  if (status != crosstive::kOk) {{\n    crosstive::fail<Abi, {errors}>(rt, status, error);\n  }}"
    )
    .unwrap();
    match result {
        Pass::Nothing => out.push_str("  return jsi::Value::undefined();\n"),
        Pass::Scalar | Pass::Text => writeln!(out, "  return {returns}::toJs(rt, out);").unwrap(),
        Pass::Bytes => writeln!(out, "  return {returns}::toJs(rt, std::move(out));").unwrap(),
        Pass::Wire => {
            writeln!(
                out,
                "  crosstive::Reader reader(out);\n  return {returns}::read(rt, reader);"
            )
            .unwrap();
        }
    }
    out
}

fn member_function(out: &mut String, module: &Module, member: &Member) {
    let js_name = js_name(member);
    writeln!(
        out,
        "jsi::Value {js_name}_(jsi::Runtime &rt, react::TurboModule &turboModule, const jsi::Value *args, size_t count) {{"
    )
    .unwrap();
    let body = member_body(module, member);
    match platform_condition(module, member) {
        Some(condition) => {
            writeln!(out, "#if {condition}").unwrap();
            out.push_str(&body);
            out.push_str("#else\n");
            match member.kind {
                MemberKind::Async => writeln!(
                    out,
                    "  return crosstive::rejectUnavailable(rt, Abi::name, \"{js_name}\");"
                )
                .unwrap(),
                MemberKind::Event => out.push_str("  return crosstive::silentSubscription(rt);\n"),
                MemberKind::Sync => out.push_str("  return jsi::Value::null();\n"),
            }
            out.push_str("#endif\n");
        }
        None => out.push_str(&body),
    }
    out.push_str("}\n\n");
}

fn header(module: &Module) -> String {
    let class = native_name(module);
    let has_events = module.members.iter().any(|m| m.kind == MemberKind::Event);
    let mut out = String::new();
    writeln!(out, "// {GENERATED_NOTICE}").unwrap();
    out.push_str("#pragma once\n\n#include <memory>\n\n#include <crosstive/Runtime.h>\n\n");
    if has_container(module) {
        writeln!(out, "#include \"{}.h\"\n", container_name(module)).unwrap();
    }
    writeln!(
        out,
        "// The `{}` module as React Native sees it.",
        module.name
    )
    .unwrap();
    writeln!(out, "class {class} final : public crosstive::Module {{").unwrap();
    out.push_str(" public:\n");
    writeln!(
        out,
        "  static constexpr const char *kModuleName = \"{class}\";\n"
    )
    .unwrap();
    writeln!(
        out,
        "  explicit {class}(std::shared_ptr<facebook::react::CallInvoker> jsInvoker);"
    )
    .unwrap();
    if module.kind == ModuleKind::Platform {
        out.push_str("\n  // Reports the end of this JavaScript runtime to the implementation.\n");
        out.push_str("  std::shared_ptr<void> session;\n");
    }
    if has_events {
        out.push_str("\n  // Listeners of each event. Defined with the glue.\n");
        out.push_str("  struct Events;\n  std::shared_ptr<Events> events;\n");
    }
    out.push_str("};\n");
    out
}

/// The Fabric component every view of the module is mounted in: an empty
/// view with two props. Written as React Native's generator writes one.
fn view_header(module: &Module) -> String {
    let name = container_name(module);
    format!(
        "// {GENERATED_NOTICE}\n\
         //\n\
         // The Fabric component that holds the views of the `{module}` module: an\n\
         // empty container with the view's type and the id its React component chose.\n\
         #pragma once\n\n\
         #include <string>\n\n\
         #include <react/renderer/components/view/ConcreteViewShadowNode.h>\n\
         #include <react/renderer/components/view/ViewProps.h>\n\
         #include <react/renderer/core/ConcreteComponentDescriptor.h>\n\
         #include <react/renderer/core/PropsParserContext.h>\n\
         #include <react/renderer/core/propsConversions.h>\n\n\
         namespace facebook::react {{\n\n\
         inline constexpr char {name}ComponentName[] = \"{name}\";\n\n\
         class {name}Props final : public ViewProps {{\n \
         public:\n  \
         {name}Props() = default;\n  \
         {name}Props(const PropsParserContext &context, const {name}Props &source, const RawProps &rawProps)\n      \
         : ViewProps(context, source, rawProps),\n        \
         viewType(convertRawProp(context, rawProps, \"viewType\", source.viewType, {{}})),\n        \
         viewId(convertRawProp(context, rawProps, \"viewId\", source.viewId, {{0}})) {{}}\n\n  \
         // Name of the view in the spec.\n  \
         std::string viewType{{}};\n  \
         // Names one instance; 0 until JavaScript sets it.\n  \
         int viewId{{0}};\n\n\
         #ifdef RN_SERIALIZABLE_STATE\n  \
         ComponentName getDiffPropsImplementationTarget() const override {{\n    \
         return {name}ComponentName;\n  }}\n\n  \
         folly::dynamic getDiffProps(const Props *prevProps) const override {{\n    \
         static const auto defaultProps = {name}Props();\n    \
         const auto *oldProps = prevProps == nullptr ? &defaultProps : static_cast<const {name}Props *>(prevProps);\n    \
         if (this == oldProps) {{\n      return folly::dynamic::object();\n    }}\n    \
         folly::dynamic result = HostPlatformViewProps::getDiffProps(prevProps);\n    \
         if (viewType != oldProps->viewType) {{\n      result[\"viewType\"] = viewType;\n    }}\n    \
         if (viewId != oldProps->viewId) {{\n      result[\"viewId\"] = viewId;\n    }}\n    \
         return result;\n  }}\n\
         #endif\n\
         }};\n\n\
         using {name}ShadowNode = ConcreteViewShadowNode<{name}ComponentName, {name}Props>;\n\
         using {name}ComponentDescriptor = ConcreteComponentDescriptor<{name}ShadowNode>;\n\n\
         }} // namespace facebook::react\n",
        module = module.name,
    )
}

fn source(module: &Module) -> String {
    let class = native_name(module);
    let prefix = prefix(module);
    let namespace = format!("crosstive::generated::{}", snake(&module.name));
    let events: Vec<&Member> = module
        .members
        .iter()
        .filter(|m| m.kind == MemberKind::Event)
        .collect();

    let mut out = String::new();
    writeln!(out, "// {GENERATED_NOTICE}").unwrap();
    writeln!(out, "#include \"{class}.h\"\n").unwrap();
    out.push_str("#include <mutex>\n#include <string>\n#include <utility>\n\n");
    if module.kind == ModuleKind::Rust {
        out.push_str("#include <crosstive/Host.h>\n\n");
    }
    writeln!(out, "#include \"{prefix}.h\"\n").unwrap();
    writeln!(out, "namespace {namespace} {{\n").unwrap();
    out.push_str("using namespace facebook;\n\n");
    writeln!(
        out,
        "struct Abi {{\n  static constexpr const char *name = \"{}\";\n  \
         static constexpr crosstive::FreeFn free = &{prefix}_free;\n}};\n",
        module.name
    )
    .unwrap();

    if module.kind == ModuleKind::Rust {
        writeln!(
            out,
            "// Runs before the first member call. A failure here reaches JavaScript and\n\
             // the next call tries again.\n\
             void init() {{\n  static std::once_flag once;\n  std::call_once(once, [] {{\n    \
             std::string dataDir = crosstive::host::dataDir();\n    \
             std::string cacheDir = crosstive::host::cacheDir();\n    \
             {prefix}_init(crosstive::utf8(dataDir), dataDir.size(), crosstive::utf8(cacheDir), cacheDir.size());\n  \
             }});\n}}\n"
        )
        .unwrap();
    }

    for item in module.enums.iter().filter(|e| e.is_plain()) {
        let name = &item.name;
        let tags = tags(item);
        let names: Vec<String> = tags.iter().map(|tag| format!("\"{tag}\"")).collect();
        writeln!(
            out,
            "struct {name}Names {{\n  static constexpr const char *names[] = {{{}}};\n  \
             static constexpr const char *expected = \"{}\";\n}};\n\
             using {name}Codec = crosstive::PlainEnum<{name}Names>;\n",
            names.join(", "),
            one_of(&tags)
        )
        .unwrap();
    }
    let data_enums: Vec<&Enum> = module.enums.iter().filter(|e| !e.is_plain()).collect();
    let compound = module
        .records
        .iter()
        .map(|r| &r.name)
        .chain(data_enums.iter().map(|e| &e.name));
    for name in compound {
        writeln!(
            out,
            "struct {name}Codec {{\n  static void write{WRITE};\n  static jsi::Value read{READ};\n}};\n"
        )
        .unwrap();
    }
    for record in &module.records {
        record_codec(&mut out, record);
    }
    for item in data_enums {
        enum_codec(&mut out, item);
    }
    for item in &module.errors {
        error_codec(&mut out, item);
    }

    for member in &events {
        writeln!(
            out,
            "using {}Event = crosstive::Event<Abi, {}>;",
            pascal(&member.name),
            codec(&member.returns)
        )
        .unwrap();
    }
    if !events.is_empty() {
        out.push('\n');
    }
    writeln!(out, "}} // namespace {namespace}\n").unwrap();
    if !events.is_empty() {
        writeln!(out, "struct {class}::Events {{").unwrap();
        for member in &events {
            let field = format!(
                "  {namespace}::{}Event {}{{&{sym}_subscribe, &{sym}_unsubscribe}};",
                pascal(&member.name),
                camel(&member.name),
                sym = symbol(module, member),
            );
            match platform_condition(module, member) {
                Some(condition) => writeln!(out, "#if {condition}\n{field}\n#endif").unwrap(),
                None => writeln!(out, "{field}").unwrap(),
            }
        }
        out.push_str("};\n\n");
    }
    writeln!(out, "namespace {namespace} {{\n").unwrap();

    for member in &module.members {
        member_function(&mut out, module, member);
    }
    writeln!(out, "}} // namespace {namespace}\n").unwrap();

    writeln!(
        out,
        "{class}::{class}(std::shared_ptr<facebook::react::CallInvoker> jsInvoker)\n    \
         : crosstive::Module(kModuleName, std::move(jsInvoker)){} {{",
        if events.is_empty() {
            ""
        } else {
            ", events(std::make_shared<Events>())"
        }
    )
    .unwrap();
    if module.kind == ModuleKind::Platform {
        let start = format!(
            "  session = std::make_shared<crosstive::Session<&{prefix}_javascript_stopped>>();\n"
        );
        match module_condition(module) {
            Some(condition) => write!(out, "#if {condition}\n{start}#endif\n").unwrap(),
            None => out.push_str(&start),
        }
    }
    for member in &module.members {
        let js_name = js_name(member);
        let count = match member.kind {
            MemberKind::Event => 1,
            MemberKind::Sync | MemberKind::Async => member.params.len(),
        };
        writeln!(
            out,
            "  methodMap_[\"{js_name}\"] = MethodMetadata{{{count}, {namespace}::{js_name}_}};"
        )
        .unwrap();
    }
    out.push_str("}\n");
    out
}

impl Generate for Cpp {
    fn id(&self) -> &'static str {
        "cpp"
    }

    fn generate(&self, module: &Module) -> Vec<Output> {
        let container = has_container(module).then(|| Output {
            path: manifest::cpp_view_header(module),
            content: view_header(module),
        });
        let module = &lower(module);
        let mut outputs = vec![
            Output {
                path: manifest::cpp_header(module),
                content: header(module),
            },
            Output {
                path: manifest::cpp_source(module),
                content: source(module),
            },
        ];
        outputs.extend(container);
        outputs
    }
}
