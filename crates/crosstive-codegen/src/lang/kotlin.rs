//! Kotlin plugin: what a module implemented in Kotlin needs on Android. One
//! file declares the types and the interface to implement, one bridges the
//! interface to JVM primitives and byte arrays, and the JNI glue implements
//! the module's C ABI by calling that bridge.

use std::fmt::Write;

use crosstive_ir::{Enum, Field, Member, MemberKind, Module, ModuleKind, Record, Type, View};

use super::{Generate, Language, block_comment, uses_json};
use crate::abi::{Pass, pass, prefix, symbol};
use crate::names::{camel, screaming, snake};
use crate::views::{self, Hidden, Role};
use crate::{GENERATED_NOTICE, Output, manifest};

pub struct Kotlin;

/// The platform this plugin generates for.
const PLATFORM: &str = "android";

const KEYWORDS: &[&str] = &[
    "as",
    "break",
    "class",
    "continue",
    "do",
    "else",
    "false",
    "for",
    "fun",
    "if",
    "in",
    "interface",
    "is",
    "null",
    "object",
    "package",
    "return",
    "super",
    "this",
    "throw",
    "true",
    "try",
    "typealias",
    "typeof",
    "val",
    "var",
    "when",
    "while",
];

/// Kotlin package of a module: `io.github.hyodotdev.crosstive.kv`.
pub(crate) fn package(module: &Module) -> String {
    format!(
        "io.github.hyodotdev.crosstive.{}",
        module.name.to_ascii_lowercase()
    )
}

/// The class the JNI glue and the runtime call: the module's bridge.
pub fn bridge_class(module: &Module) -> String {
    format!("{}.{}Bridge", package(module), module.name)
}

/// Kotlin's comments nest, so the `/*` of `image/*` would open one: a zero-width space parts it.
fn doc_comment(out: &mut String, docs: Option<&str>, indent: &str) {
    let docs = docs.map(|docs| docs.replace("/*", "/\u{200B}*"));
    block_comment(out, docs.as_deref(), indent);
}

/// The views Android draws.
fn drawn(module: &Module) -> impl Iterator<Item = &View> {
    module.views.iter().filter(|view| view.runs_on(PLATFORM))
}

/// What a bridge function runs: a member of the module, or a view's host.
enum Target<'a> {
    Module,
    View(&'a Hidden<'a>),
}

/// The bridge's host of every `view` on screen: `swatchViews`.
fn host(view: &View) -> String {
    format!("{}Views", camel(&snake(&view.name)))
}

/// What holds the event channels of `view`: `SwatchChannels`.
fn channels(view: &View) -> String {
    format!("{}Channels", view.name)
}

/// How a scalar crosses JNI: the C++ type, the signature character, the name
/// in `CallStatic<Name>Method`, and the Kotlin type of the bridge parameter.
struct Jni {
    cpp: &'static str,
    signature: char,
    call: &'static str,
    kotlin: &'static str,
    /// Conversions between the bridge type and the spec's Kotlin type.
    from_jvm: &'static str,
    to_jvm: &'static str,
}

/// The field of the C++ `Bridge` struct that holds a member's method. The
/// underscore keeps a member named like a C++ keyword, such as `register`,
/// a valid name, as in the JSI glue.
fn member_field(method: &str) -> String {
    format!("{method}_")
}

fn jni(ty: &Type) -> Jni {
    let (cpp, signature, call, kotlin, from_jvm, to_jvm) = match ty {
        Type::Bool => ("jboolean", 'Z', "Boolean", "Boolean", "", ""),
        Type::I8 => ("jbyte", 'B', "Byte", "Byte", "", ""),
        Type::I16 => ("jshort", 'S', "Short", "Short", "", ""),
        Type::I32 => ("jint", 'I', "Int", "Int", "", ""),
        Type::I64 => ("jlong", 'J', "Long", "Long", "", ""),
        Type::U8 => ("jbyte", 'B', "Byte", "Byte", ".toUByte()", ".toByte()"),
        Type::U16 => ("jshort", 'S', "Short", "Short", ".toUShort()", ".toShort()"),
        Type::U32 => ("jint", 'I', "Int", "Int", ".toUInt()", ".toInt()"),
        Type::U64 => ("jlong", 'J', "Long", "Long", ".toULong()", ".toLong()"),
        Type::F32 => ("jfloat", 'F', "Float", "Float", "", ""),
        Type::F64 => ("jdouble", 'D', "Double", "Double", "", ""),
        other => unreachable!("`{other:?}` is not a scalar"),
    };
    Jni {
        cpp,
        signature,
        call,
        kotlin,
        from_jvm,
        to_jvm,
    }
}

/// Statement that writes `value` with a `WireWriter` receiver.
fn write(ty: &Type, value: &str) -> String {
    match ty {
        Type::Unit => String::new(),
        Type::Option { of } => format!("option({value}) {{ {} }}", write(of, "it")),
        Type::List { of } => format!("list({value}) {{ {} }}", write(of, "it")),
        Type::Map { of } => format!("map({value}) {{ {} }}", write(of, "it")),
        other => format!("{}({value})", codec(other)),
    }
}

/// Expression that reads a value with a `WireReader` receiver.
fn read(ty: &Type) -> String {
    match ty {
        Type::Unit => "Unit".into(),
        Type::Option { of } => format!("option {{ {} }}", read(of)),
        Type::List { of } => format!("list {{ {} }}", read(of)),
        Type::Map { of } => format!("map {{ {} }}", read(of)),
        other => format!("{}()", codec(other)),
    }
}

/// Name of the reader and writer function of a non-generic type.
fn codec(ty: &Type) -> String {
    match ty {
        Type::Bool => "bool".into(),
        Type::I8 => "i8".into(),
        Type::I16 => "i16".into(),
        Type::I32 => "i32".into(),
        Type::I64 => "i64".into(),
        Type::U8 => "u8".into(),
        Type::U16 => "u16".into(),
        Type::U32 => "u32".into(),
        Type::U64 => "u64".into(),
        Type::F32 => "f32".into(),
        Type::F64 => "f64".into(),
        Type::String => "string".into(),
        Type::Bytes => "bytes".into(),
        Type::Json => "json".into(),
        Type::Record { name } | Type::Enum { name } => camel(&snake(name)),
        other => unreachable!("`{other:?}` has no single codec"),
    }
}

/// How every JNI function starts.
const ENTER: &str =
    "  JNIEnv *env = jni::env();\n  jni::Frame frame(env);\n  const Bridge &b = bridge(env);\n";

impl Kotlin {
    fn properties(&self, out: &mut String, fields: &[Field], indent: &str, is_error: bool) {
        for field in fields {
            doc_comment(out, field.docs.as_deref(), indent);
            // An error's `message` is the exception message.
            let modifier = if is_error && field.name == "message" {
                "override "
            } else {
                ""
            };
            writeln!(
                out,
                "{indent}{modifier}val {}: {},",
                self.field_name(&field.name),
                self.map_type(&field.ty)
            )
            .unwrap();
        }
    }

    fn parameters(&self, fields: &[Field]) -> String {
        let params: Vec<String> = fields
            .iter()
            .map(|f| format!("{}: {}", self.field_name(&f.name), self.map_type(&f.ty)))
            .collect();
        params.join(", ")
    }

    fn sealed(&self, out: &mut String, item: &Enum, is_error: bool) {
        let name = &item.name;
        doc_comment(out, item.docs.as_deref(), "");
        let (keyword, parent) = if is_error {
            ("sealed class", format!("{name}()"))
        } else {
            ("sealed interface", name.clone())
        };
        if is_error {
            writeln!(out, "{keyword} {name} : Exception() {{").unwrap();
        } else {
            writeln!(out, "{keyword} {name} {{").unwrap();
        }
        for variant in &item.variants {
            doc_comment(out, variant.docs.as_deref(), "    ");
            let variant_name = &variant.name;
            if variant.fields.is_empty() {
                // An exception carries its own stack trace, so it is not shared.
                let kind = if is_error { "class" } else { "data object" };
                writeln!(out, "    {kind} {variant_name} : {parent}").unwrap();
            } else {
                let kind = if is_error { "class" } else { "data class" };
                writeln!(out, "    {kind} {variant_name}(").unwrap();
                self.properties(out, &variant.fields, "        ", is_error);
                writeln!(out, "    ) : {parent}").unwrap();
            }
        }
        out.push_str("}\n");
    }

    fn codecs(&self, out: &mut String, module: &Module) {
        for record in &module.records {
            let name = &record.name;
            let function = codec(&Type::Record { name: name.clone() });
            writeln!(out, "internal fun WireWriter.{function}(value: {name}) {{").unwrap();
            for field in &record.fields {
                let value = format!("value.{}", self.field_name(&field.name));
                writeln!(out, "    {}", write(&field.ty, &value)).unwrap();
            }
            out.push_str("}\n\n");
            writeln!(
                out,
                "internal fun WireReader.{function}(): {name} = {name}("
            )
            .unwrap();
            for field in &record.fields {
                writeln!(
                    out,
                    "    {} = {},",
                    self.field_name(&field.name),
                    read(&field.ty)
                )
                .unwrap();
            }
            out.push_str(")\n\n");
        }
        for item in module.enums.iter().chain(&module.errors) {
            let name = &item.name;
            let function = codec(&Type::Enum { name: name.clone() });
            let plain = item.is_plain() && !module.errors.contains(item);
            if plain {
                writeln!(
                    out,
                    "internal fun WireWriter.{function}(value: {name}) = i32(value.ordinal)\n"
                )
                .unwrap();
                writeln!(
                    out,
                    "internal fun WireReader.{function}(): {name} =\n    \
                     {name}.entries.getOrNull(i32()) ?: throw WireException(\"unknown `{name}` variant\")\n"
                )
                .unwrap();
                continue;
            }
            writeln!(
                out,
                "internal fun WireWriter.{function}(value: {name}) {{\n    when (value) {{"
            )
            .unwrap();
            for (index, variant) in item.variants.iter().enumerate() {
                let mut body = vec![format!("i32({index})")];
                for field in &variant.fields {
                    let value = format!("value.{}", self.field_name(&field.name));
                    body.push(write(&field.ty, &value));
                }
                writeln!(
                    out,
                    "        is {name}.{} -> {{\n            {}\n        }}",
                    variant.name,
                    body.join("\n            ")
                )
                .unwrap();
            }
            out.push_str("    }\n}\n\n");
            writeln!(
                out,
                "internal fun WireReader.{function}(): {name} = when (i32()) {{"
            )
            .unwrap();
            for (index, variant) in item.variants.iter().enumerate() {
                let variant_name = &variant.name;
                if variant.fields.is_empty() {
                    let construct = if module.errors.contains(item) {
                        "()"
                    } else {
                        ""
                    };
                    writeln!(out, "    {index} -> {name}.{variant_name}{construct}").unwrap();
                    continue;
                }
                writeln!(out, "    {index} -> {name}.{variant_name}(").unwrap();
                for field in &variant.fields {
                    writeln!(
                        out,
                        "        {} = {},",
                        self.field_name(&field.name),
                        read(&field.ty)
                    )
                    .unwrap();
                }
                out.push_str("    )\n");
            }
            writeln!(
                out,
                "    else -> throw WireException(\"unknown `{name}` variant\")\n}}\n"
            )
            .unwrap();
        }
    }

    /// `suspend fun get(key: String): String?`
    fn signature(&self, member: &Member) -> String {
        let name = self.field_name(&member.name);
        if member.kind == MemberKind::Event {
            return format!("fun {name}(): Flow<{}>", self.map_type(&member.returns));
        }
        let mut signature = String::new();
        if member.kind == MemberKind::Async {
            signature.push_str("suspend ");
        }
        write!(signature, "fun {name}({})", self.parameters(&member.params)).unwrap();
        if member.returns != Type::Unit {
            write!(signature, ": {}", self.map_type(&member.returns)).unwrap();
        }
        signature
    }

    fn types(&self, module: &Module) -> String {
        let has_events = module
            .members_on(PLATFORM)
            .any(|m| m.kind == MemberKind::Event);
        let views: Vec<&View> = drawn(module).collect();
        let has_view_events = views.iter().any(|view| view.events().next().is_some());
        let mut out = String::new();
        writeln!(out, "// {GENERATED_NOTICE}\n").unwrap();
        writeln!(out, "package {}\n", package(module)).unwrap();
        if has_view_events {
            out.push_str("import io.github.hyodotdev.crosstive.Broadcast\n");
        }
        if uses_json(module) {
            out.push_str("import io.github.hyodotdev.crosstive.Json\n");
        }
        out.push_str(
            "import io.github.hyodotdev.crosstive.WireException\n\
             import io.github.hyodotdev.crosstive.WireReader\n\
             import io.github.hyodotdev.crosstive.WireWriter\n",
        );
        if has_events {
            out.push_str("import kotlinx.coroutines.flow.Flow\n");
        }
        out.push('\n');
        for record in &module.records {
            self.generate_record(&mut out, record);
            out.push('\n');
        }
        for item in &module.enums {
            self.generate_enum(&mut out, item);
            out.push('\n');
        }
        for item in &module.errors {
            self.generate_error(&mut out, module, item);
            out.push('\n');
        }

        for view in &views {
            self.view(&mut out, view);
            out.push('\n');
        }
        if !module.members.is_empty() {
            self.interface(&mut out, module);
        }
        // The records view events cross in have codecs like any other.
        let mut wired = module.clone();
        for view in &views {
            let events = view.events();
            wired
                .records
                .extend(events.map(|event| views::hidden_record(view, event)));
        }
        self.codecs(&mut out, &wired);
        out.truncate(out.trim_end().len());
        out.push('\n');
        out
    }

    /// The declarations of one view: the interface its class implements, what
    /// it emits events with, and the record each event crosses in.
    fn view(&self, out: &mut String, view: &View) {
        let name = &view.name;
        let events = views::events_type(view);
        let docs = format!(
            "{}\n\nImplement this interface in an `android.view.View` subclass named `{name}`\n\
             whose constructor takes a `Context`. Every member runs on the main thread,\n\
             and React sizes the view.",
            view.docs.as_deref().unwrap_or_default()
        );
        doc_comment(out, Some(docs.trim()), "");
        writeln!(
            out,
            "interface {name}Spec {{\n    \
             /** Emits the view's events. Declare it as `override var events = {events}()`. */\n    \
             var events: {events}\n\n    \
             /** Shows [props]: the first ones right after the constructor, then every change. */\n    \
             fun update(props: {})",
            view.props
        )
        .unwrap();
        for command in view.commands() {
            out.push('\n');
            doc_comment(out, command.docs.as_deref(), "    ");
            writeln!(out, "    {}", self.signature(command)).unwrap();
        }
        writeln!(
            out,
            "}}\n\n\
             /**\n * Emits the events of one `{name}`. A new one emits nothing; the view gets the\n \
             * one that does when it appears.\n */\n\
             class {events} internal constructor(private val viewId: Int?) {{\n    \
             constructor() : this(null)"
        )
        .unwrap();
        for event in view.events() {
            out.push('\n');
            doc_comment(out, event.docs.as_deref(), "    ");
            let method = self.field_name(&event.name);
            let (param, value) = match &event.returns {
                Type::Unit => (String::new(), ""),
                ty => (format!("event: {}", self.map_type(ty)), ", event"),
            };
            writeln!(
                out,
                "    fun {method}({param}) {{\n        \
                 viewId?.let {{ {}.{method}.send({}(it{value})) }}\n    }}",
                channels(view),
                views::event_record(view, event),
            )
            .unwrap();
        }
        out.push_str("}\n");
        if view.events().next().is_none() {
            return;
        }
        writeln!(
            out,
            "\n/** Where every `{name}` sends an event, and the bridge reads it. */\n\
             internal object {} {{",
            channels(view)
        )
        .unwrap();
        for event in view.events() {
            writeln!(
                out,
                "    val {} = Broadcast<{}>()",
                self.field_name(&event.name),
                views::event_record(view, event)
            )
            .unwrap();
        }
        out.push_str("}\n");
        for event in view.events() {
            // Only generated code names the record.
            let mut record = String::new();
            self.generate_record(&mut record, &views::hidden_record(view, event));
            out.push('\n');
            out.push_str(&record.replace("data class", "internal data class"));
        }
    }

    /// The interface the module's class implements.
    fn interface(&self, out: &mut String, module: &Module) {
        let name = &module.name;
        let docs = format!(
            "{}\n\nImplement this interface in a class named `{name}Module` with a constructor\n\
             that takes no arguments. It runs the first time JavaScript uses the module,\n\
             or when the app starts for a module that sets `startsAtLaunch`.",
            module.docs.as_deref().unwrap_or_default()
        );
        doc_comment(out, Some(docs.trim()), "");
        writeln!(out, "interface {name}Spec {{").unwrap();
        for member in module.members_on(PLATFORM) {
            let mut docs = member.docs.clone().unwrap_or_default();
            if member.kind == MemberKind::Event {
                docs.push_str(
                    "\n\nCollected while at least one listener is subscribed, and cancelled when\n\
                     the last one leaves.",
                );
            }
            doc_comment(out, Some(&docs), "    ");
            if let Some(error) = &member.error {
                writeln!(out, "    @Throws({error}::class)").unwrap();
            }
            writeln!(out, "    {}\n", self.signature(member)).unwrap();
        }
        out.push_str(
            "    /**\n     \
             * Runs when the JavaScript that used the module is gone, such as on a\n     \
             * reload. Stop what it started; the next JavaScript gets the same instance.\n     \
             * Does nothing unless the module implements it.\n     \
             */\n    \
             fun javaScriptStopped() = Unit\n}\n\n",
        );
    }

    fn bridge_member(&self, out: &mut String, member: &Member, target: &Target) {
        let name = self.field_name(&member.name);
        if member.kind == MemberKind::Event {
            let sources = format!("{}Sources", camel(&member.name));
            let flow = match target {
                Target::Module => format!("module.{name}()"),
                Target::View(hidden) => {
                    let Role::Event(event) = hidden.role else {
                        unreachable!("an event member carries an event");
                    };
                    let channel = self.field_name(&event.name);
                    format!("{}.{channel}.flow", channels(hidden.view))
                }
            };
            writeln!(
                out,
                "    private val {sources} = EventSources()\n\n    \
                 @JvmStatic\n    fun {}Subscribe(context: Long, emit: Long) =\n        \
                 {sources}.subscribe(context, emit, {flow}) {{ {} }}\n\n    \
                 @JvmStatic\n    fun {}Unsubscribe(context: Long) = {sources}.unsubscribe(context)",
                camel(&member.name),
                write(&member.returns, "it"),
                camel(&member.name),
            )
            .unwrap();
            return;
        }

        let mut params = Vec::new();
        let mut args = Vec::new();
        for (index, param) in member.params.iter().enumerate() {
            match pass(&param.ty) {
                Pass::Scalar => {
                    let jni = jni(&param.ty);
                    params.push(format!("a{index}: {}", jni.kotlin));
                    args.push(format!("a{index}{}", jni.from_jvm));
                }
                Pass::Text => {
                    params.push(format!("a{index}: ByteArray"));
                    args.push(format!("a{index}.decodeToString()"));
                }
                Pass::Bytes => {
                    params.push(format!("a{index}: ByteArray"));
                    args.push(format!("a{index}"));
                }
                Pass::Wire => {
                    params.push(format!("a{index}: ByteArray"));
                    args.push(format!("decode(a{index}) {{ {} }}", read(&param.ty)));
                }
                Pass::Nothing => unreachable!("a parameter has a value"),
            }
        }
        let call = match target {
            Target::Module => format!("module.{name}({})", args.join(", ")),
            Target::View(hidden) => {
                let (host, id) = (host(hidden.view), &args[0]);
                match hidden.role {
                    Role::Props => format!("{host}.update({id}, {})", args[1]),
                    Role::Drop => format!("{host}.drop({id})"),
                    Role::Command(command) => format!(
                        "{host}.command({id}) {{ it.{}({}) }}",
                        self.field_name(&command.name),
                        args[1..].join(", ")
                    ),
                    Role::Event(_) => unreachable!("an event is not called"),
                }
            }
        };
        let guarded = |body: String| match &member.error {
            Some(error) => format!("{}Or {{ {body} }}", camel(&snake(error))),
            None => body,
        };

        out.push_str("    @JvmStatic\n");
        if member.kind == MemberKind::Async {
            params.push("context: Long".into());
            params.push("done: Long".into());
            let encoded = match &member.returns {
                Type::Unit => format!("{call}; ByteArray(0)"),
                ty => format!("val value = {call}; encode {{ {} }}", write(ty, "value")),
            };
            writeln!(
                out,
                "    fun {name}({}) = calls.launch(context, done) {{\n        {}\n    }}",
                params.join(", "),
                guarded(encoded)
            )
            .unwrap();
            return;
        }
        let (returns, body) = match pass(&member.returns) {
            Pass::Nothing => (String::new(), call),
            Pass::Scalar => {
                let jni = jni(&member.returns);
                (format!(": {}", jni.kotlin), format!("{call}{}", jni.to_jvm))
            }
            Pass::Text => (": ByteArray".into(), format!("{call}.encodeToByteArray()")),
            Pass::Bytes => (": ByteArray".into(), call),
            Pass::Wire => (
                ": ByteArray".into(),
                format!(
                    "{call}.let {{ value -> encode {{ {} }} }}",
                    write(&member.returns, "value")
                ),
            ),
        };
        let body = guarded(body);
        if returns.is_empty() {
            writeln!(
                out,
                "    fun {name}({}) {{\n        {body}\n    }}",
                params.join(", ")
            )
            .unwrap();
        } else {
            writeln!(
                out,
                "    fun {name}({}){returns} =\n        {body}",
                params.join(", ")
            )
            .unwrap();
        }
    }

    fn bridge(&self, module: &Module) -> String {
        let name = &module.name;
        let mut out = String::new();
        writeln!(out, "// {GENERATED_NOTICE}\n").unwrap();
        writeln!(out, "package {}\n", package(module)).unwrap();
        let views: Vec<&View> = drawn(module).collect();
        out.push_str(
            "import io.github.hyodotdev.crosstive.CallOrder\n\
             import io.github.hyodotdev.crosstive.EventSources\n\
             import io.github.hyodotdev.crosstive.ModuleFailure\n",
        );
        if !views.is_empty() {
            out.push_str("import io.github.hyodotdev.crosstive.ViewHost\n");
        }
        out.push_str(
            "import io.github.hyodotdev.crosstive.decode\n\
             import io.github.hyodotdev.crosstive.encode\n\n",
        );
        for error in &module.errors {
            let function = camel(&snake(&error.name));
            writeln!(
                out,
                "/** Runs [member] and turns its error into the form that crosses to JavaScript. */\n\
                 private inline fun <T> {function}Or(member: () -> T): T = try {{\n    member()\n\
                 }} catch (error: {}) {{\n    throw ModuleFailure(encode {{ {function}(error) }})\n}}\n",
                error.name
            )
            .unwrap();
        }
        // A module that only has views has no class to create.
        let (instance, mut stopped) = if module.members.is_empty() {
            (String::new(), Vec::new())
        } else {
            let calls = match module
                .members_on(PLATFORM)
                .any(|member| member.kind == MemberKind::Async)
            {
                true => "    private val calls = CallOrder()\n\n",
                false => "",
            };
            (
                format!(
                    "    private val module: {name}Spec by lazy {{ {name}Module() }}\n\n{calls}    \
                     /** Creates the module. The runtime calls it at launch for a module that starts then. */\n    \
                     @JvmStatic\n    fun launch() {{\n        module\n    }}\n\n"
                ),
                vec!["module.javaScriptStopped()".to_owned()],
            )
        };
        stopped.extend(views.iter().map(|view| format!("{}.reset()", host(view))));
        let stopped = match stopped.as_slice() {
            [] => " = Unit".to_owned(),
            [one] if views.is_empty() => format!(" = {one}"),
            all => format!(" {{\n        {}\n    }}", all.join("\n        ")),
        };
        writeln!(
            out,
            "/**\n * What the JNI glue calls: `{name}Module` behind JVM primitives and byte\n \
             * arrays. A string is UTF-8; a record, enum, option, list, map, or JSON value\n \
             * is in the wire format.\n */\n\
             @Suppress(\"unused\")\ninternal object {name}Bridge {{\n{instance}    \
             @JvmStatic\n    fun javaScriptStopped(){stopped}"
        )
        .unwrap();
        for member in module.members_on(PLATFORM) {
            out.push('\n');
            self.bridge_member(&mut out, member, &Target::Module);
        }
        let hidden = views::hidden(module);
        for view in &views {
            let view_name = &view.name;
            writeln!(
                out,
                "\n    private val {} = ViewHost<{view_name}, {}>(\n        \
                 {{ context, id ->\n            \
                 {view_name}(context).also {{\n                \
                 val spec: {view_name}Spec = it\n                \
                 spec.events = {}(id)\n            }}\n        }},\n        \
                 {{ view, props -> view.update(props) }},\n    )",
                host(view),
                view.props,
                views::events_type(view),
            )
            .unwrap();
            for hidden in hidden.iter().filter(|hidden| hidden.view == *view) {
                out.push('\n');
                self.bridge_member(&mut out, &hidden.member, &Target::View(hidden));
            }
        }
        if !views.is_empty() {
            let hosts: Vec<String> = views
                .iter()
                .map(|view| format!("\"{}\" to {}", view.name, host(view)))
                .collect();
            writeln!(
                out,
                "\n    /** The host of the views of each type, for the container React Native mounts. */\n    \
                 val views: Map<String, ViewHost<*, *>> = mapOf({})",
                hosts.join(", ")
            )
            .unwrap();
        }
        out.push_str("}\n");
        out
    }

    fn jni_member(&self, out: &mut String, module: &Module, member: &Member) {
        let symbol = symbol(module, member);
        let method = camel(&member.name);
        const ERROR_OUT: &str = "uint8_t **cts_error, size_t *cts_error_len";
        if member.kind == MemberKind::Event {
            writeln!(
                out,
                "int32_t {symbol}_subscribe(void *cts_context, void (*cts_emit)(void *, uint8_t *, size_t), {ERROR_OUT}) {{\n{ENTER}  \
                 env->CallStaticVoidMethod(b.cls, b.{method}Subscribe, reinterpret_cast<jlong>(cts_context), reinterpret_cast<jlong>(cts_emit));\n  \
                 return jni::failure(env, cts_error, cts_error_len);\n}}\n\n\
                 void {symbol}_unsubscribe(void *cts_context) {{\n{ENTER}  \
                 env->CallStaticVoidMethod(b.cls, b.{method}Unsubscribe, reinterpret_cast<jlong>(cts_context));\n  \
                 env->ExceptionClear();\n}}\n"
            )
            .unwrap();
            return;
        }

        let mut params = Vec::new();
        let mut setup = String::new();
        let mut args = vec!["b.cls".to_owned(), format!("b.{}", member_field(&method))];
        for (index, param) in member.params.iter().enumerate() {
            match pass(&param.ty) {
                Pass::Scalar => {
                    params.push(format!("{} a{index}", super::c::scalar(&param.ty)));
                    args.push(format!("static_cast<{}>(a{index})", jni(&param.ty).cpp));
                }
                _ => {
                    params.push(format!("const uint8_t *a{index}, size_t a{index}_len"));
                    writeln!(
                        setup,
                        "  jbyteArray v{index} = jni::toBytes(env, a{index}, a{index}_len);"
                    )
                    .unwrap();
                    args.push(format!("v{index}"));
                }
            }
        }

        if member.kind == MemberKind::Async {
            params.push("void *cts_context".into());
            params.push("void (*cts_done)(void *, int32_t, uint8_t *, size_t)".into());
            args.push("reinterpret_cast<jlong>(cts_context)".into());
            args.push("reinterpret_cast<jlong>(cts_done)".into());
            writeln!(
                out,
                "void {symbol}({}) {{\n{ENTER}{setup}  env->CallStaticVoidMethod({});\n  \
                 // The call only starts the member; a failure here means it never started.\n  \
                 uint8_t *error = nullptr;\n  size_t error_len = 0;\n  \
                 if (int32_t status = jni::failure(env, &error, &error_len)) {{\n    \
                 cts_done(cts_context, status, error, error_len);\n  }}\n}}\n",
                params.join(", "),
                args.join(", ")
            )
            .unwrap();
            return;
        }

        let result = pass(&member.returns);
        match result {
            Pass::Nothing => {}
            Pass::Scalar => params.push(format!("{} *cts_out", super::c::scalar(&member.returns))),
            _ => params.push("uint8_t **cts_out, size_t *cts_out_len".into()),
        }
        params.push(ERROR_OUT.into());
        writeln!(
            out,
            "int32_t {symbol}({}) {{\n{ENTER}{setup}",
            params.join(", ")
        )
        .unwrap();
        out.truncate(out.trim_end().len());
        out.push('\n');
        let args = args.join(", ");
        const CHECK: &str = "  if (int32_t status = jni::failure(env, cts_error, cts_error_len)) {\n    return status;\n  }\n";
        match result {
            Pass::Nothing => {
                writeln!(
                    out,
                    "  env->CallStaticVoidMethod({args});\n{CHECK}  return 0;"
                )
                .unwrap();
            }
            Pass::Scalar => {
                let jni = jni(&member.returns);
                writeln!(
                    out,
                    "  {} value = env->CallStatic{}Method({args});\n{CHECK}  \
                     *cts_out = static_cast<{}>(value);\n  return 0;",
                    jni.cpp,
                    jni.call,
                    super::c::scalar(&member.returns)
                )
                .unwrap();
            }
            _ => {
                writeln!(
                    out,
                    "  auto value = static_cast<jbyteArray>(env->CallStaticObjectMethod({args}));\n{CHECK}  \
                     jni::give(env, value, cts_out, cts_out_len);\n  return 0;"
                )
                .unwrap();
            }
        }
        out.push_str("}\n\n");
    }

    /// JNI signature of a bridge method: `([BI)[B`.
    fn jni_signature(&self, member: &Member) -> String {
        let mut signature = String::from("(");
        for param in &member.params {
            match pass(&param.ty) {
                Pass::Scalar => signature.push(jni(&param.ty).signature),
                _ => signature.push_str("[B"),
            }
        }
        if member.kind == MemberKind::Async {
            signature.push_str("JJ)V");
            return signature;
        }
        signature.push(')');
        match pass(&member.returns) {
            Pass::Nothing => signature.push('V'),
            Pass::Scalar => signature.push(jni(&member.returns).signature),
            _ => signature.push_str("[B"),
        }
        signature
    }

    fn jni(&self, module: &Module) -> String {
        let module = &views::lower(module);
        let name = &module.name;
        let prefix = prefix(module);
        let class = format!("{}/{name}Bridge", package(module).replace('.', "/"));
        // Bridge methods, the fields that hold them, and their JNI signatures,
        // in declaration order.
        let method =
            |name: &str, signature: &str| (name.to_owned(), name.to_owned(), signature.to_owned());
        let mut methods = vec![method("javaScriptStopped", "()V")];
        for member in module.members_on(PLATFORM) {
            let name = camel(&member.name);
            if member.kind == MemberKind::Event {
                methods.push(method(&format!("{name}Subscribe"), "(JJ)V"));
                methods.push(method(&format!("{name}Unsubscribe"), "(J)V"));
            } else {
                methods.push((
                    name.clone(),
                    member_field(&name),
                    self.jni_signature(member),
                ));
            }
        }

        let mut out = String::new();
        writeln!(out, "// {GENERATED_NOTICE}").unwrap();
        writeln!(
            out,
            "//\n// Implements the C ABI in `generated/c/{prefix}.h` by calling `{name}Bridge` in Kotlin.\n"
        )
        .unwrap();
        out.push_str("#include <cstdlib>\n\n#include <crosstive/Jni.h>\n\n");
        writeln!(out, "#include \"{prefix}.h\"\n").unwrap();
        out.push_str(
            "namespace {\n\nnamespace jni = crosstive::jni;\n\nstruct Bridge {\n  jclass cls;\n",
        );
        for (_, field, _) in &methods {
            writeln!(out, "  jmethodID {field};").unwrap();
        }
        out.push_str("};\n\n");
        writeln!(
            out,
            "// Looked up on first use. A missing class or method throws, and the next\n\
             // call tries again.\n\
             const Bridge &bridge(JNIEnv *env) {{\n  static const Bridge instance = [env] {{\n    \
             jni::runtime(env);\n    \
             auto cls = static_cast<jclass>(env->NewGlobalRef(jni::findClass(env, \"{class}\")));\n    \
             Bridge found{{\n        cls,"
        )
        .unwrap();
        for (method, _, signature) in &methods {
            writeln!(
                out,
                "        env->GetStaticMethodID(cls, \"{method}\", \"{signature}\"),"
            )
            .unwrap();
        }
        out.push_str(
            "    };\n    jni::throwPending(env);\n    return found;\n  }();\n  return instance;\n}\n\n} // namespace\n\n",
        );
        writeln!(
            out,
            "void {prefix}_free(uint8_t *data, size_t) {{\n  std::free(data);\n}}\n\n\
             void {prefix}_javascript_stopped(void) {{\n{ENTER}  \
             env->CallStaticVoidMethod(b.cls, b.javaScriptStopped);\n  \
             env->ExceptionClear();\n}}\n"
        )
        .unwrap();
        for member in module.members_on(PLATFORM) {
            self.jni_member(&mut out, module, member);
        }
        out.truncate(out.trim_end().len());
        out.push('\n');
        out
    }
}

impl Generate for Kotlin {
    fn id(&self) -> &'static str {
        "kotlin"
    }

    fn generate(&self, module: &Module) -> Vec<Output> {
        let on_platform = module.platforms.iter().any(|id| id == PLATFORM);
        if module.kind != ModuleKind::Platform || !on_platform {
            return Vec::new();
        }
        vec![
            Output {
                path: manifest::kotlin_source(&module.name),
                content: self.types(module),
            },
            Output {
                path: manifest::kotlin_source(&format!("{}Bridge", module.name)),
                content: self.bridge(module),
            },
            Output {
                path: manifest::jni_source(module),
                content: self.jni(module),
            },
        ]
    }
}

impl Language for Kotlin {
    fn map_type(&self, ty: &Type) -> String {
        match ty {
            Type::Unit => "Unit".into(),
            Type::Bool => "Boolean".into(),
            Type::I8 => "Byte".into(),
            Type::I16 => "Short".into(),
            Type::I32 => "Int".into(),
            Type::I64 => "Long".into(),
            Type::U8 => "UByte".into(),
            Type::U16 => "UShort".into(),
            Type::U32 => "UInt".into(),
            Type::U64 => "ULong".into(),
            Type::F32 => "Float".into(),
            Type::F64 => "Double".into(),
            Type::String => "String".into(),
            Type::Bytes => "ByteArray".into(),
            Type::Option { of } => format!("{}?", self.map_type(of)),
            Type::List { of } => format!("List<{}>", self.map_type(of)),
            Type::Map { of } => format!("Map<String, {}>", self.map_type(of)),
            Type::Record { name } | Type::Enum { name } => name.clone(),
            Type::Json => "Json".into(),
        }
    }

    fn escape_keyword(&self, name: &str) -> String {
        if KEYWORDS.contains(&name) {
            format!("`{name}`")
        } else {
            name.to_owned()
        }
    }

    fn field_name(&self, snake: &str) -> String {
        self.escape_keyword(&camel(snake))
    }

    fn generate_record(&self, out: &mut String, record: &Record) {
        doc_comment(out, record.docs.as_deref(), "");
        writeln!(out, "data class {}(", record.name).unwrap();
        self.properties(out, &record.fields, "    ", false);
        out.push_str(")\n");
    }

    fn generate_enum(&self, out: &mut String, item: &Enum) {
        if !item.is_plain() {
            self.sealed(out, item, false);
            return;
        }
        doc_comment(out, item.docs.as_deref(), "");
        writeln!(out, "enum class {} {{", item.name).unwrap();
        for variant in &item.variants {
            doc_comment(out, variant.docs.as_deref(), "    ");
            writeln!(out, "    {},", screaming(&variant.name)).unwrap();
        }
        out.push_str("}\n");
    }

    fn generate_error(&self, out: &mut String, _module: &Module, item: &Enum) {
        self.sealed(out, item, true);
    }
}
