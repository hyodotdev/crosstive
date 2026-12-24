//! `crosstive::Json` is a spec type in every position, in every language.

use crosstive_codegen::{Declaration, SourceFile, generate, parse_spec};
use crosstive_ir::{Module, Type};

const TYPES: &str = "/// Entry.\n#[crosstive::record]\npub struct Entry {\n\
    pub body: Json,\npub note: Option<Json>,\npub items: Vec<Json>,\n\
    pub named: HashMap<String, Json>,\n}\n\
    /// Change.\n#[crosstive::enumeration]\npub enum Change { Set { value: crosstive::Json }, Cleared }\n\
    /// Card props.\n#[crosstive::record]\npub struct CardProps { pub data: Json }\n";

fn spec(kind: &str, views: &str) -> String {
    format!(
        "use std::collections::HashMap;\nuse crosstive::Json;\n\
         /// Demo.\n#[crosstive::module(kind = \"{kind}\")]\npub trait Demo {{\n\
         /// Echoes.\nfn echo(&self, value: Json) -> Json;\n\
         /// Stores.\nasync fn store(&self, entry: Entry, change: Change) -> Option<Json>;\n\
         /// Changed.\n#[crosstive::event]\nfn changed(&self) -> Entry;\n}}\n{views}{TYPES}"
    )
}

const VIEW: &str = "/// Card.\n#[crosstive::view(name = \"Card\", props = CardProps)]\npub trait Card {\n\
    /// Shows.\nfn show(&self, data: Json);\n\
    /// Picked.\n#[crosstive::event]\nfn picked(&self) -> Json;\n}\n";

fn parse(text: &str) -> Module {
    let files = [SourceFile {
        path: "modules/demo/spec/src/lib.rs".into(),
        text: text.into(),
    }];
    parse_spec(&files).unwrap_or_else(|errors| panic!("the spec is valid: {errors:?}"))
}

fn output(module: &Module, path: &str) -> String {
    generate(module, &Declaration::default())
        .into_iter()
        .find(|output| output.path == path)
        .unwrap_or_else(|| panic!("`{path}` is generated"))
        .content
}

#[test]
fn json_parses_in_every_position() {
    let module = parse(&spec("platform", VIEW));
    assert_eq!(module.members[0].params[0].ty, Type::Json);
    assert_eq!(module.members[0].returns, Type::Json);
    let json = || Box::new(Type::Json);
    assert_eq!(module.members[1].returns, Type::Option { of: json() });
    let entry: Vec<&Type> = module.records[0].fields.iter().map(|f| &f.ty).collect();
    assert_eq!(
        entry,
        [
            &Type::Json,
            &Type::Option { of: json() },
            &Type::List { of: json() },
            &Type::Map { of: json() }
        ]
    );
    // Written with its path, it is the same type.
    assert_eq!(module.enums[0].variants[0].fields[0].ty, Type::Json);
    assert_eq!(module.views[0].members[0].params[0].ty, Type::Json);
    assert_eq!(module.views[0].members[1].returns, Type::Json);
    assert!(module.to_json().contains("\"kind\": \"json\""));
    assert_eq!(Module::from_json(&module.to_json()).unwrap(), module);
}

#[test]
fn a_platform_module_names_the_runtime_type_in_each_language() {
    let module = parse(&spec("platform", VIEW));

    let facade = output(&module, "src/index.ts");
    assert!(
        facade.contains("import {createView, requireModule, type Json, type Subscription, type ViewComponent} from 'crosstive';"),
        "{facade}"
    );
    assert!(facade.contains("  echo(value: Json): Json;"), "{facade}");
    assert!(
        facade.contains("  store(entry: Entry, change: Change): Promise<Json | null>;"),
        "{facade}"
    );
    assert!(facade.contains("  note: Json | null;"), "{facade}");
    assert!(facade.contains("  items: Json[];"), "{facade}");
    assert!(
        facade.contains("  named: Record<string, Json>;"),
        "{facade}"
    );
    assert!(facade.contains("  data: Json;"), "{facade}");
    assert!(
        facade.contains("onPicked?: (event: Json) => void"),
        "{facade}"
    );
    assert!(facade.contains("show(data: Json): void"), "{facade}");
    let declarations = output(&module, "types/index.d.ts");
    assert!(declarations.contains("type Json"), "{declarations}");

    let cpp = output(&module, "generated/cpp/CrosstiveDemo.cpp");
    assert!(
        cpp.contains("crosstive::Json::write(rt, args[0], a0, \"value\");"),
        "{cpp}"
    );
    assert!(
        cpp.contains("return crosstive::Json::read(rt, reader);"),
        "{cpp}"
    );
    assert!(
        cpp.contains("crosstive::Opt<crosstive::Json>::write(rt, object.getProperty(rt, \"note\"), w, \"note\");"),
        "{cpp}"
    );
    assert!(
        cpp.contains("crosstive::Map<crosstive::Json>::read(rt, r)"),
        "{cpp}"
    );
    assert!(
        cpp.contains(
            "&crosstive::complete<Abi, crosstive::Opt<crosstive::Json>, crosstive::NoError>"
        ),
        "{cpp}"
    );
    // A `Json` crosses the C ABI as wire bytes, like a record.
    let header = output(&module, "generated/c/cts_demo.h");
    assert!(
        header.contains("cts_demo_echo(const uint8_t *value, size_t value_len, uint8_t **cts_out, size_t *cts_out_len,"),
        "{header}"
    );

    let swift = output(&module, "generated/ios/Demo.swift");
    assert!(swift.contains("func echo(value: Json) -> Json"), "{swift}");
    assert!(swift.contains("var note: Json?"), "{swift}");
    assert!(swift.contains("var named: [String: Json]"), "{swift}");
    assert!(swift.contains("case set(value: Json)"), "{swift}");

    let kotlin = output(&module, "generated/android/kotlin/Demo.kt");
    assert!(
        kotlin.contains("import io.github.hyodotdev.crosstive.Json\n"),
        "{kotlin}"
    );
    assert!(kotlin.contains("fun echo(value: Json): Json"), "{kotlin}");
    assert!(kotlin.contains("val items: List<Json>,"), "{kotlin}");
    assert!(kotlin.contains("map(value.named) { json(it) }"), "{kotlin}");
    assert!(kotlin.contains("note = option { json() },"), "{kotlin}");

    let web = output(&module, "generated/web/Demo.ts");
    assert!(
        web.contains("params: [['value', c.json]],\n      returns: c.json,"),
        "{web}"
    );
    assert!(web.contains("['named', () => c.map(c.json)]"), "{web}");

    let reference = output(&module, "generated/reference.md");
    assert!(reference.contains("echo(value: Json): Json"), "{reference}");
}

#[test]
fn a_rust_module_reads_and_writes_json_in_its_glue() {
    let module = parse(&spec("rust", ""));
    let glue = output(&module, "generated/rust/glue.rs");
    assert!(
        glue.contains("let a0 = abi::decode(a0, a0_len, |r| r.json())?;"),
        "{glue}"
    );
    assert!(
        glue.contains("abi::give(abi::encode(|w| { w.json(&value); }), out, out_len);"),
        "{glue}"
    );
    assert!(
        glue.contains("w.option(&value.note, |w, item| { w.json(item); });"),
        "{glue}"
    );
    assert!(glue.contains("named: r.map(|r| r.json())?,"), "{glue}");
}

#[test]
fn a_module_without_json_imports_nothing_for_it() {
    let module = parse(
        "/// Demo.\n#[crosstive::module(kind = \"platform\")]\npub trait Demo {\n/// Pings.\nfn ping(&self);\n}\n",
    );
    assert!(!output(&module, "src/index.ts").contains("Json"));
    assert!(!output(&module, "generated/android/kotlin/Demo.kt").contains("Json"));
}

#[test]
fn the_caller_names_the_type_of_a_row() {
    let module = parse(
        "use std::collections::HashMap;\n/// Demo.\n#[crosstive::module(kind = \"platform\")]\npub trait Demo {\n\
         /// Reads.\nasync fn query(&self, sql: String) -> Vec<HashMap<String, crosstive::Json>>;\n}\n",
    );
    let types = output(&module, "types/index.d.ts");
    let signature = "query<Row = Record<string, Json>>(sql: string): Promise<Row[]>;";
    assert!(types.contains(signature), "{types}");
}

#[test]
fn an_event_that_sends_rows_names_no_type() {
    let module = parse(
        "use std::collections::HashMap;\n/// Demo.\n#[crosstive::module(kind = \"platform\")]\npub trait Demo {\n\
         /// Rows came.\n#[crosstive::event]\nfn arrived(&self) -> Vec<HashMap<String, crosstive::Json>>;\n}\n",
    );
    let types = output(&module, "types/index.d.ts");
    assert!(!types.contains("<Row"), "{types}");
}
