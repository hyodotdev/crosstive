//! Swift plugin: what a module implemented in Swift needs on iOS and tvOS. One file
//! declares the types and the protocol to implement; the other implements
//! the module's C ABI over that protocol.

use std::fmt::Write;

use crosstive_ir::{
    Enum, Field, Member, MemberKind, Module, ModuleKind, PLATFORMS, Record, Type, View,
};

use super::{Generate, Language};
use crate::abi::{Pass, pass, prefix, symbol};
use crate::names::{camel, snake};
use crate::views::{self, Hidden, Role};
use crate::{GENERATED_NOTICE, Output, manifest};

pub struct Swift;

/// Language of the platforms this plugin generates for.
const LANGUAGE: &str = "swift";

/// Where something that `runs_on` some platforms exists in Swift: `None` when
/// no Swift platform of `module` has it, otherwise the `#if` condition of the
/// ones that do, which is `None` when all of them do.
fn condition(module: &Module, runs_on: impl Fn(&str) -> bool) -> Option<Option<String>> {
    let platforms: Vec<_> = PLATFORMS
        .iter()
        .filter(|p| p.language == LANGUAGE && module.platforms.iter().any(|id| id == p.id))
        .collect();
    let on: Vec<_> = platforms.iter().filter(|p| runs_on(p.id)).collect();
    match on.len() {
        0 => None,
        n if n == platforms.len() => Some(None),
        _ => {
            let os: Vec<String> = on
                .iter()
                .map(|p| format!("os({})", p.display_name))
                .collect();
            Some(Some(os.join(" || ")))
        }
    }
}

/// The members `module` has on any Swift platform, each with its condition.
fn members(module: &Module) -> Vec<(&Member, Option<String>)> {
    module
        .members
        .iter()
        .filter_map(|member| Some((member, condition(module, |id| member.runs_on(id))?)))
        .collect()
}

/// The views a Swift platform of `module` draws, each with its condition.
fn drawn(module: &Module) -> Vec<(&View, Option<String>)> {
    module
        .views
        .iter()
        .filter_map(|view| Some((view, condition(module, |id| view.runs_on(id))?)))
        .collect()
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

/// Writes `text`, inside `#if condition` when there is one.
fn guarded(out: &mut String, condition: Option<&str>, text: &str) {
    match condition {
        Some(condition) => write!(out, "#if {condition}\n{text}#endif\n").unwrap(),
        None => out.push_str(text),
    }
}

const KEYWORDS: &[&str] = &[
    "Any",
    "Protocol",
    "Self",
    "Type",
    "as",
    "associatedtype",
    "break",
    "case",
    "catch",
    "class",
    "continue",
    "default",
    "defer",
    "deinit",
    "do",
    "else",
    "enum",
    "extension",
    "fallthrough",
    "false",
    "fileprivate",
    "for",
    "func",
    "guard",
    "if",
    "import",
    "in",
    "init",
    "inout",
    "internal",
    "is",
    "let",
    "nil",
    "operator",
    "private",
    "protocol",
    "public",
    "repeat",
    "rethrows",
    "return",
    "self",
    "static",
    "struct",
    "subscript",
    "super",
    "switch",
    "throw",
    "throws",
    "true",
    "try",
    "typealias",
    "var",
    "where",
    "while",
];

/// Writes `docs` as `///` lines at `indent`.
fn doc_comment(out: &mut String, docs: Option<&str>, indent: &str) {
    for line in docs.unwrap_or_default().lines() {
        let line = format!("{indent}/// {line}");
        out.push_str(line.trim_end());
        out.push('\n');
    }
}

impl Swift {
    /// The type spelled so an initializer can follow it: `Optional<String>`.
    fn nominal(&self, ty: &Type) -> String {
        match ty {
            Type::Option { of } => format!("Optional<{}>", self.nominal(of)),
            Type::List { of } => format!("Array<{}>", self.nominal(of)),
            Type::Map { of } => format!("Dictionary<String, {}>", self.nominal(of)),
            other => self.map_type(other),
        }
    }

    /// `NotReady` → `notReady`.
    fn case_name(&self, variant: &str) -> String {
        self.field_name(&snake(variant))
    }

    fn parameters(&self, fields: &[Field]) -> String {
        let params: Vec<String> = fields
            .iter()
            .map(|f| format!("{}: {}", self.field_name(&f.name), self.map_type(&f.ty)))
            .collect();
        params.join(", ")
    }

    fn wire_enum(&self, out: &mut String, item: &Enum) {
        let name = &item.name;
        writeln!(out, "extension {name}: Wire {{").unwrap();
        out.push_str("    public init(from reader: inout WireReader) throws {\n");
        out.push_str("        switch try UInt32(from: &reader) {\n");
        for (index, variant) in item.variants.iter().enumerate() {
            let case = self.case_name(&variant.name);
            if variant.fields.is_empty() {
                writeln!(out, "        case {index}: self = .{case}").unwrap();
                continue;
            }
            writeln!(out, "        case {index}:").unwrap();
            writeln!(out, "            self = .{case}(").unwrap();
            let last = variant.fields.len() - 1;
            for (position, field) in variant.fields.iter().enumerate() {
                writeln!(
                    out,
                    "                {}: try {}(from: &reader){}",
                    self.field_name(&field.name),
                    self.nominal(&field.ty),
                    if position == last { "" } else { "," }
                )
                .unwrap();
            }
            out.push_str("            )\n");
        }
        writeln!(
            out,
            "        default: throw WireError(\"unknown `{name}` variant\")\n        }}\n    }}\n"
        )
        .unwrap();
        out.push_str(
            "    public func write(to writer: inout WireWriter) {\n        switch self {\n",
        );
        for (index, variant) in item.variants.iter().enumerate() {
            let case = self.case_name(&variant.name);
            if variant.fields.is_empty() {
                writeln!(out, "        case .{case}:").unwrap();
            } else {
                let bindings: Vec<String> = variant
                    .fields
                    .iter()
                    .map(|f| self.field_name(&f.name))
                    .collect();
                writeln!(out, "        case let .{case}({}):", bindings.join(", ")).unwrap();
            }
            writeln!(out, "            UInt32({index}).write(to: &writer)").unwrap();
            for field in &variant.fields {
                writeln!(
                    out,
                    "            {}.write(to: &writer)",
                    self.field_name(&field.name)
                )
                .unwrap();
            }
        }
        out.push_str("        }\n    }\n}\n");
    }

    fn enumeration(&self, out: &mut String, item: &Enum, conformances: &str) {
        doc_comment(out, item.docs.as_deref(), "");
        writeln!(out, "public enum {}: {conformances} {{", item.name).unwrap();
        for variant in &item.variants {
            doc_comment(out, variant.docs.as_deref(), "    ");
            for field in &variant.fields {
                if let Some(docs) = &field.docs {
                    let text = docs.lines().collect::<Vec<_>>().join(" ");
                    writeln!(out, "    ///\n    /// - `{}`: {text}", camel(&field.name)).unwrap();
                }
            }
            let case = self.case_name(&variant.name);
            if variant.fields.is_empty() {
                writeln!(out, "    case {case}").unwrap();
            } else {
                writeln!(out, "    case {case}({})", self.parameters(&variant.fields)).unwrap();
            }
        }
        out.push_str("}\n\n");
        self.wire_enum(out, item);
    }

    /// `func get(key: String) throws(KvError) -> String?`
    fn signature(&self, member: &Member) -> String {
        let name = self.field_name(&member.name);
        if member.kind == MemberKind::Event {
            return format!(
                "func {name}() -> AsyncStream<{}>",
                self.map_type(&member.returns)
            );
        }
        let mut signature = format!("func {name}({})", self.parameters(&member.params));
        if member.kind == MemberKind::Async {
            signature.push_str(" async");
        }
        if let Some(error) = &member.error {
            write!(signature, " throws({error})").unwrap();
        }
        if member.returns != Type::Unit {
            write!(signature, " -> {}", self.map_type(&member.returns)).unwrap();
        }
        signature
    }

    fn types(&self, module: &Module) -> String {
        let name = &module.name;
        let mut out = String::new();
        writeln!(out, "// {GENERATED_NOTICE}\n").unwrap();
        let views = drawn(module);
        out.push_str("import CrosstiveRuntime\nimport Foundation\n");
        if !views.is_empty() {
            out.push_str("import UIKit\n");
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

        for (view, condition) in &views {
            let mut text = String::new();
            self.view(&mut text, view);
            guarded(&mut out, condition.as_deref(), &text);
            out.push('\n');
        }
        if module.members.is_empty() {
            out.truncate(out.trim_end().len());
            out.push('\n');
            return out;
        }

        doc_comment(&mut out, module.docs.as_deref(), "");
        writeln!(
            out,
            "///\n/// Implement this protocol in a class named `{name}Module`."
        )
        .unwrap();
        writeln!(out, "public protocol {name}Spec: AnyObject {{").unwrap();
        out.push_str(
            "    /// Runs the first time JavaScript uses the module, or when the app starts\n    \
             /// for a module that sets `startsAtLaunch`. An error thrown here reaches\n    \
             /// JavaScript from every member.\n    init() throws\n",
        );
        for (member, condition) in members(module) {
            out.push('\n');
            let mut docs = member.docs.clone().unwrap_or_default();
            if member.kind == MemberKind::Event {
                docs.push_str(
                    "\n\nCalled when the first listener subscribes. The stream ends when the\n\
                     last one leaves; stop the source in the stream's `onTermination`.",
                );
            }
            let mut text = String::new();
            doc_comment(&mut text, Some(&docs), "    ");
            writeln!(text, "    {}", self.signature(member)).unwrap();
            guarded(&mut out, condition.as_deref(), &text);
        }
        writeln!(
            out,
            "\n    /// Runs when the JavaScript that used the module is gone, such as on a\n    \
             /// reload. Stop what it started; the next JavaScript gets the same instance.\n    \
             /// Does nothing unless the module implements it.\n    \
             func javaScriptStopped()\n}}\n\n\
             extension {name}Spec {{\n    public func javaScriptStopped() {{}}\n}}"
        )
        .unwrap();
        out
    }

    /// The declarations of one view: the protocol its class adopts, what it
    /// emits events with, and the record each event crosses in.
    fn view(&self, out: &mut String, view: &View) {
        let name = &view.name;
        let events = views::events_type(view);
        let props = &view.props;
        doc_comment(out, view.docs.as_deref(), "");
        writeln!(
            out,
            "///\n/// Implement this protocol in a `UIView` subclass named `{name}`. Every\n\
             /// requirement runs on the main thread, and React sizes the view.\n\
             public protocol {name}Spec: UIView {{\n    \
             /// Runs when the view first appears.\n    \
             init()\n\n    \
             /// Emits the view's events. Declare it as `var events = {events}()`.\n    \
             var events: {events} {{ get set }}\n\n    \
             /// Shows `props`: the first ones right after `init`, then every change.\n    \
             func update(_ props: {props})"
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
             /// Emits the events of one `{name}`. A new one emits nothing; the view gets\n\
             /// the one that does when it appears.\n\
             public struct {events} {{\n    \
             let viewId: Int32?\n\n    \
             public init() {{\n        viewId = nil\n    }}\n\n    \
             init(viewId: Int32) {{\n        self.viewId = viewId\n    }}"
        )
        .unwrap();
        for event in view.events() {
            out.push('\n');
            doc_comment(out, event.docs.as_deref(), "    ");
            let method = self.field_name(&event.name);
            let (param, value) = match &event.returns {
                Type::Unit => (String::new(), ""),
                ty => (format!("_ event: {}", self.map_type(ty)), ", value: event"),
            };
            writeln!(
                out,
                "    public func {method}({param}) {{\n        \
                 guard let viewId else {{ return }}\n        \
                 {}.{method}.send({}(viewId: viewId{value}))\n    }}",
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
            "\n/// Where every `{name}` sends an event, and the bridge reads it.\nenum {} {{",
            channels(view)
        )
        .unwrap();
        for event in view.events() {
            writeln!(
                out,
                "    static let {} = Broadcast<{}>()",
                self.field_name(&event.name),
                views::event_record(view, event)
            )
            .unwrap();
        }
        out.push_str("}\n");
        for event in view.events() {
            // Only generated code names the record, so it is not public.
            let mut record = String::new();
            self.generate_record(&mut record, &views::hidden_record(view, event));
            out.push('\n');
            out.push_str(&record.replace("public ", ""));
        }
    }

    fn bridge_member(&self, out: &mut String, module: &Module, member: &Member, target: &Target) {
        let symbol = symbol(module, member);
        if member.kind == MemberKind::Event {
            let sources = format!("{}Sources", camel(&member.name));
            let (guard, stream) = match target {
                Target::Module => (
                    "guard let module = Abi.module(instance, errorOut, errorLen) else { return Abi.internalError }\n    ",
                    format!("module.{}()", self.field_name(&member.name)),
                ),
                Target::View(hidden) => {
                    let Role::Event(event) = hidden.role else {
                        unreachable!("an event member carries an event");
                    };
                    let channel = self.field_name(&event.name);
                    ("", format!("{}.{channel}.stream()", channels(hidden.view)))
                }
            };
            writeln!(
                out,
                "private let {sources} = EventSources()\n\n\
                 @_cdecl(\"{symbol}_subscribe\")\n\
                 public func {symbol}_subscribe(_ context: UnsafeMutableRawPointer?, _ emit: Abi.Emit, _ errorOut: Abi.Out, _ errorLen: Abi.OutLen) -> Int32 {{\n    \
                 {guard}{sources}.subscribe(context, emit, {stream})\n    \
                 return Abi.ok\n}}\n\n\
                 @_cdecl(\"{symbol}_unsubscribe\")\n\
                 public func {symbol}_unsubscribe(_ context: UnsafeMutableRawPointer?) {{\n    \
                 {sources}.unsubscribe(context)\n}}\n"
            )
            .unwrap();
            return;
        }

        let is_async = member.kind == MemberKind::Async;
        let mut params = Vec::new();
        let mut guards = String::new();
        let mut args = Vec::new();
        for (index, param) in member.params.iter().enumerate() {
            let label = self.field_name(&param.name);
            let slice = format!("_ a{index}: UnsafePointer<UInt8>?, _ a{index}Len: Int");
            match pass(&param.ty) {
                Pass::Scalar => {
                    params.push(format!("_ a{index}: {}", self.map_type(&param.ty)));
                    args.push((label, format!("a{index}")));
                }
                Pass::Text => {
                    params.push(slice);
                    // Copied here: the pointer does not outlive this call.
                    writeln!(
                        guards,
                        "    let v{index} = Abi.string(a{index}, a{index}Len)"
                    )
                    .unwrap();
                    args.push((label, format!("v{index}")));
                }
                Pass::Bytes => {
                    params.push(slice);
                    writeln!(
                        guards,
                        "    let v{index} = Abi.bytes(a{index}, a{index}Len)"
                    )
                    .unwrap();
                    args.push((label, format!("v{index}")));
                }
                Pass::Wire => {
                    params.push(slice);
                    let decode = if is_async {
                        format!("completion.decode(a{index}, a{index}Len)")
                    } else {
                        format!("Abi.decode(a{index}, a{index}Len, errorOut, errorLen)")
                    };
                    let otherwise = if is_async {
                        "return"
                    } else {
                        "return Abi.internalError"
                    };
                    writeln!(
                        guards,
                        "    guard let v{index}: {} = {decode} else {{ {otherwise} }}",
                        self.map_type(&param.ty)
                    )
                    .unwrap();
                    args.push((label, format!("v{index}")));
                }
                Pass::Nothing => unreachable!("a parameter has a value"),
            }
        }
        let labeled = |args: &[(String, String)]| {
            let args: Vec<String> = args.iter().map(|(l, v)| format!("{l}: {v}")).collect();
            args.join(", ")
        };
        let call = match target {
            Target::Module => format!(
                "{}{}module.{}({})",
                if member.error.is_some() { "try " } else { "" },
                if is_async { "await " } else { "" },
                self.field_name(&member.name),
                labeled(&args)
            ),
            Target::View(hidden) => {
                let (host, id) = (host(hidden.view), &args[0].1);
                match hidden.role {
                    Role::Props => format!("{host}.update({id}, {})", args[1].1),
                    Role::Drop => format!("{host}.drop({id})"),
                    Role::Command(command) => format!(
                        "{host}.command({id}) {{ $0.{}({}) }}",
                        self.field_name(&command.name),
                        labeled(&args[1..])
                    ),
                    Role::Event(_) => unreachable!("an event is not called"),
                }
            }
        };
        let result = pass(&member.returns);

        writeln!(out, "@_cdecl(\"{symbol}\")").unwrap();
        if is_async {
            params.push("_ context: UnsafeMutableRawPointer?, _ done: Abi.Done".into());
            writeln!(out, "public func {symbol}({}) {{", params.join(", ")).unwrap();
            out.push_str("    let completion = Completion(context, done)\n");
            out.push_str(&guards);
            let settle = match result {
                Pass::Nothing => format!("{call}\n            completion.resolve()"),
                _ => format!("completion.resolve({call})"),
            };
            // The module is found inside: the closure crosses to another thread.
            out.push_str(
                "    calls.start {\n        \
                 guard let module = completion.module(instance) else { return }\n",
            );
            match &member.error {
                Some(error) => writeln!(
                    out,
                    "        do throws({error}) {{\n            {settle}\n        }} catch {{\n            completion.reject(error)\n        }}\n    }}"
                )
                .unwrap(),
                None => writeln!(
                    out,
                    "        {}\n    }}",
                    settle.replace("\n            ", "\n        ")
                )
                .unwrap(),
            }
            out.push_str("}\n");
            return;
        }

        match result {
            Pass::Nothing => {}
            Pass::Scalar => params.push(format!(
                "_ out: UnsafeMutablePointer<{}>",
                self.map_type(&member.returns)
            )),
            _ => params.push("_ out: Abi.Out, _ outLen: Abi.OutLen".into()),
        }
        params.push("_ errorOut: Abi.Out, _ errorLen: Abi.OutLen".into());
        writeln!(
            out,
            "public func {symbol}({}) -> Int32 {{",
            params.join(", ")
        )
        .unwrap();
        if matches!(target, Target::Module) {
            out.push_str(
                "    guard let module = Abi.module(instance, errorOut, errorLen) else { return Abi.internalError }\n",
            );
        }
        out.push_str(&guards);
        let store = match result {
            Pass::Nothing => call,
            Pass::Scalar => format!("out.pointee = {call}"),
            Pass::Text | Pass::Bytes => format!("Abi.give({call}, out, outLen)"),
            Pass::Wire => format!("Abi.give(wire: {call}, out, outLen)"),
        };
        match &member.error {
            Some(error) => writeln!(
                out,
                "    do throws({error}) {{\n        {store}\n        return Abi.ok\n    }} catch {{\n        return Abi.fail(error, errorOut, errorLen)\n    }}"
            )
            .unwrap(),
            None => writeln!(out, "    {store}\n    return Abi.ok").unwrap(),
        }
        out.push_str("}\n");
    }

    fn bridge(&self, module: &Module) -> String {
        let name = &module.name;
        let prefix = prefix(module);
        let mut out = String::new();
        writeln!(out, "// {GENERATED_NOTICE}").unwrap();
        writeln!(
            out,
            "//\n// Implements the C ABI in `generated/c/{prefix}.h` over `{name}Module`.\n"
        )
        .unwrap();
        let views = drawn(module);
        out.push_str("import CrosstiveRuntime\nimport Foundation\n");
        if !views.is_empty() {
            out.push_str("import UIKit\n");
        }
        out.push('\n');
        // A module that only has views has no class to create.
        let mut stopped = if module.members.is_empty() {
            String::new()
        } else {
            writeln!(
                out,
                "private let instance = Instance<any {name}Spec> {{ try ({name}Module.self as any {name}Spec.Type).init() }}\n"
            )
            .unwrap();
            if members(module)
                .iter()
                .any(|(member, _)| member.kind == MemberKind::Async)
            {
                out.push_str("private let calls = CallOrder()\n\n");
            }
            writeln!(
                out,
                "/// Creates the module. The app calls it at launch for a module that starts then.\n\
                 @_cdecl(\"{prefix}_launch\")\npublic func {prefix}_launch() {{\n    _ = instance.module\n}}\n"
            )
            .unwrap();
            "\n    instance.module?.javaScriptStopped()\n".into()
        };
        for (view, condition) in &views {
            if stopped.is_empty() {
                stopped.push('\n');
            }
            guarded(
                &mut stopped,
                condition.as_deref(),
                &format!("    {}.reset()\n", host(view)),
            );
        }
        writeln!(
            out,
            "@_cdecl(\"{prefix}_free\")\npublic func {prefix}_free(_ data: UnsafeMutablePointer<UInt8>?, _ size: Int) {{\n    Abi.free(data, size)\n}}\n\n\
             @_cdecl(\"{prefix}_javascript_stopped\")\npublic func {prefix}_javascript_stopped() {{{stopped}}}"
        )
        .unwrap();
        for (member, condition) in members(module) {
            out.push('\n');
            let mut text = String::new();
            self.bridge_member(&mut text, module, member, &Target::Module);
            guarded(&mut out, condition.as_deref(), &text);
        }
        if views.is_empty() {
            return out;
        }

        let hidden = views::hidden(module);
        let lowered = views::lower(module);
        let mut cases = String::new();
        for (view, condition) in &views {
            let name = &view.name;
            let host = host(view);
            let mut text = format!(
                "private let {host} = ViewHost<{name}, {}>(\n    \
                 make: {{ id in\n        \
                 let view = {name}()\n        \
                 let spec: any {name}Spec = view\n        \
                 spec.events = {}(viewId: id)\n        \
                 return view\n    }},\n    \
                 update: {{ view, props in view.update(props) }})\n",
                view.props,
                views::events_type(view),
            );
            for hidden in hidden.iter().filter(|hidden| hidden.view == *view) {
                text.push('\n');
                self.bridge_member(&mut text, &lowered, &hidden.member, &Target::View(hidden));
                text.truncate(text.trim_end().len());
                text.push('\n');
            }
            out.push('\n');
            guarded(&mut out, condition.as_deref(), &text);
            guarded(
                &mut cases,
                condition.as_deref(),
                &format!("    case \"{name}\": return {host}\n"),
            );
        }
        writeln!(
            out,
            "\n/// The host of the views of one type, for the container React Native mounts.\n\
             private func viewHost(_ type: UnsafePointer<CChar>) -> (any ViewAttaching)? {{\n    \
             switch String(cString: type) {{\n{cases}    \
             default: return nil\n    }}\n}}\n\n\
             @_cdecl(\"{prefix}_view_attach\")\n\
             public func {prefix}_view_attach(_ type: UnsafePointer<CChar>, _ id: Int32, _ container: UnsafeMutableRawPointer) {{\n    \
             viewHost(type)?.attach(id, Unmanaged<UIView>.fromOpaque(container).takeUnretainedValue())\n}}\n\n\
             @_cdecl(\"{prefix}_view_detach\")\n\
             public func {prefix}_view_detach(_ type: UnsafePointer<CChar>, _ id: Int32, _ container: UnsafeMutableRawPointer) {{\n    \
             viewHost(type)?.detach(id, Unmanaged<UIView>.fromOpaque(container).takeUnretainedValue())\n}}"
        )
        .unwrap();
        out
    }
}

impl Generate for Swift {
    fn id(&self) -> &'static str {
        "swift"
    }

    fn generate(&self, module: &Module) -> Vec<Output> {
        let on_platform = PLATFORMS
            .iter()
            .any(|p| p.language == LANGUAGE && module.platforms.iter().any(|id| id == p.id));
        if module.kind != ModuleKind::Platform || !on_platform {
            return Vec::new();
        }
        vec![
            Output {
                path: manifest::swift_types(module),
                content: self.types(module),
            },
            Output {
                path: manifest::swift_bridge(module),
                content: self.bridge(module),
            },
        ]
    }
}

impl Language for Swift {
    fn map_type(&self, ty: &Type) -> String {
        match ty {
            Type::Unit => "Void".into(),
            Type::Bool => "Bool".into(),
            Type::I8 => "Int8".into(),
            Type::I16 => "Int16".into(),
            Type::I32 => "Int32".into(),
            Type::I64 => "Int64".into(),
            Type::U8 => "UInt8".into(),
            Type::U16 => "UInt16".into(),
            Type::U32 => "UInt32".into(),
            Type::U64 => "UInt64".into(),
            Type::F32 => "Float".into(),
            Type::F64 => "Double".into(),
            Type::String => "String".into(),
            Type::Bytes => "Data".into(),
            Type::Option { of } => format!("{}?", self.map_type(of)),
            Type::List { of } => format!("[{}]", self.map_type(of)),
            Type::Map { of } => format!("[String: {}]", self.map_type(of)),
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
        let name = &record.name;
        doc_comment(out, record.docs.as_deref(), "");
        writeln!(out, "public struct {name}: Equatable, Sendable {{").unwrap();
        for field in &record.fields {
            doc_comment(out, field.docs.as_deref(), "    ");
            writeln!(
                out,
                "    public var {}: {}",
                self.field_name(&field.name),
                self.map_type(&field.ty)
            )
            .unwrap();
        }
        writeln!(
            out,
            "\n    public init({}) {{",
            self.parameters(&record.fields)
        )
        .unwrap();
        for field in &record.fields {
            let field = self.field_name(&field.name);
            writeln!(out, "        self.{field} = {field}").unwrap();
        }
        out.push_str("    }\n}\n\n");

        writeln!(out, "extension {name}: Wire {{").unwrap();
        out.push_str("    public init(from reader: inout WireReader) throws {\n");
        for field in &record.fields {
            writeln!(
                out,
                "        {} = try {}(from: &reader)",
                self.field_name(&field.name),
                self.nominal(&field.ty)
            )
            .unwrap();
        }
        out.push_str("    }\n\n    public func write(to writer: inout WireWriter) {\n");
        for field in &record.fields {
            writeln!(
                out,
                "        {}.write(to: &writer)",
                self.field_name(&field.name)
            )
            .unwrap();
        }
        out.push_str("    }\n}\n");
    }

    fn generate_enum(&self, out: &mut String, item: &Enum) {
        self.enumeration(out, item, "Equatable, Sendable");
    }

    fn generate_error(&self, out: &mut String, _module: &Module, item: &Enum) {
        self.enumeration(out, item, "Error, Equatable, Sendable");
    }
}
