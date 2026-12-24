//! A spec mistake is reported with its position and, where known, the fix.

use crosstive_codegen::{SourceFile, parse_spec};
use crosstive_ir::{MemberKind, ModuleKind, Type};

fn parse(text: &str) -> Result<crosstive_ir::Module, Vec<String>> {
    let files = [SourceFile {
        path: "modules/demo/spec/src/lib.rs".into(),
        text: text.into(),
    }];
    parse_spec(&files).map_err(|errors| errors.iter().map(ToString::to_string).collect())
}

/// Wraps trait members in a valid module.
fn module_with(members: &str) -> String {
    format!(
        "/// Demo.\n#[crosstive::module(kind = \"rust\")]\npub trait Demo {{\n{members}\n}}\n\
         /// Demo error.\n#[crosstive::error]\npub enum DemoError {{\n/// It failed.\nFailed }}\n\
         /// Demo record.\n#[crosstive::record]\npub struct Item {{ pub id: u32 }}\n"
    )
}

fn first_error(members: &str) -> String {
    let errors = parse(&module_with(members)).expect_err("the spec is invalid");
    errors.into_iter().next().expect("at least one error")
}

#[test]
fn parses_a_valid_module() {
    let module = parse(&module_with(
        "/// Gets.\nfn get(&self, key: String) -> Result<Option<Item>, DemoError>;\n\
         /// Waits.\nasync fn wait(&self);\n\
         /// Changes.\n#[crosstive::event]\nfn changed(&self) -> Item;",
    ))
    .expect("the spec is valid");
    assert_eq!(module.name, "Demo");
    assert_eq!(module.kind, ModuleKind::Rust);
    assert_eq!(module.platforms, ["android", "ios", "tvos", "web"]);
    let kinds: Vec<_> = module.members.iter().map(|m| m.kind).collect();
    assert_eq!(
        kinds,
        [MemberKind::Sync, MemberKind::Async, MemberKind::Event]
    );
    assert_eq!(module.members[0].error.as_deref(), Some("DemoError"));
    assert_eq!(
        module.members[0].returns,
        Type::Option {
            of: Box::new(Type::Record {
                name: "Item".into()
            })
        }
    );
    assert_eq!(module.members[1].returns, Type::Unit);
}

#[test]
fn reports_position_and_fix_for_an_unsupported_type() {
    assert_eq!(
        first_error("/// Gets.\nfn get(&self, key: &str) -> u32;"),
        "Unsupported type `&str` at modules/demo/spec/src/lib.rs:5:20. Use an owned `String`."
    );
    assert!(first_error("/// Gets.\nfn get(&self) -> usize;").contains("fixed-width integer"));
    assert!(
        first_error("/// Gets.\nfn get(&self) -> Option<Option<u8>>;").contains("Nested `Option`")
    );
    assert!(first_error("/// Gets.\nfn get(&self) -> (u8, u8);").contains("Unsupported type"));
    assert!(first_error("/// Gets.\nfn get(&self) -> Missing;").contains("Unknown type `Missing`"));
    assert!(
        first_error("/// Gets.\nfn get(&self) -> std::collections::HashMap<u8, u8>;")
            .contains("Map keys must be `String`")
    );
}

#[test]
fn rejects_logic_in_a_spec() {
    assert!(first_error("/// Gets.\nfn get(&self) -> u32 { 1 }").contains("found a function body"));
    let errors = parse(&format!(
        "{}\nfn helper() {{}}\n",
        module_with("/// Gets.\nfn get(&self);")
    ))
    .expect_err("the spec is invalid");
    assert!(errors[0].starts_with("A spec holds declarations only: found a function"));
    let errors = parse(&format!(
        "{}\nimpl Item {{}}\n",
        module_with("/// Gets.\nfn get(&self);")
    ))
    .expect_err("the spec is invalid");
    assert!(errors[0].contains("found an `impl` block"));
    assert!(first_error("/// Gets.\nfn get<T>(&self, value: T);").contains("generic parameters"));
}

#[test]
fn enforces_member_rules() {
    assert!(first_error("fn get(&self);").contains("has no documentation"));
    assert!(first_error("/// Gets.\nfn get(self);").contains("takes `&self` first"));
    assert!(first_error("/// Gets.\nfn getValue(&self);").contains("must be snake_case"));
    assert!(
        first_error("/// Gets.\nfn get(&self) -> Result<u8, Item>;")
            .contains("`Item` is not marked `#[crosstive::error]`")
    );
    assert!(
        first_error("/// Gets.\nfn get(&self, error: DemoError);")
            .contains("cannot be used as a value")
    );
    assert!(
        first_error("/// Changes.\n#[crosstive::event]\nfn changed(&self);")
            .contains("An event needs a payload type")
    );
    assert!(
        first_error("/// Changes.\n#[crosstive::event]\nasync fn changed(&self) -> u8;")
            .contains("An event cannot be `async`")
    );
    // Only a view's event may tell nothing but that it happened.
    let view = "/// Demo.\n#[crosstive::module(kind = \"platform\")]\npub trait Demo {}\n\
        /// Draws.\n#[crosstive::view(name = \"Dot\", props = DotProps)]\npub trait Dot {\n\
        /// Pressed.\n#[crosstive::event]\nfn pressed(&self);\n}\n\
        /// Props.\n#[crosstive::record]\npub struct DotProps {\n/// Size.\npub size: f64,\n}\n";
    assert_eq!(
        parse(view).expect("a valid spec").views[0].members[0].returns,
        Type::Unit
    );
}

/// A module of `kind` whose trait holds `members`.
fn module_of(kind: &str, members: &str) -> String {
    module_with(members).replace("kind = \"rust\"", &format!("kind = \"{kind}\""))
}

fn clash(kind: &str, members: &str) -> String {
    let errors = parse(&module_of(kind, members)).expect_err("the spec is invalid");
    errors.into_iter().next().expect("at least one error")
}

fn accepts(kind: &str, members: &str) {
    parse(&module_of(kind, members)).expect("the spec is valid");
}

const TAKEN_BY_BRIDGE: &str = "is taken by the generated bridge at \
    modules/demo/spec/src/lib.rs:5:4. Rename the member.";

#[test]
fn a_member_cannot_take_a_symbol_of_the_generated_bridge() {
    for (kind, name) in [
        ("rust", "free"),
        ("rust", "init"),
        ("rust", "alloc"),
        ("rust", "web_done"),
        ("rust", "web_emit"),
        ("platform", "free"),
        ("platform", "launch"),
        ("platform", "javascript_stopped"),
    ] {
        assert_eq!(
            clash(kind, &format!("/// Runs.\nfn {name}(&self);")),
            format!("Member name `{name}` {TAKEN_BY_BRIDGE}")
        );
    }
    // A symbol only the other kind of module has is free.
    accepts(
        "rust",
        "/// Runs.\nfn launch(&self);\n/// Runs.\nfn view_attach(&self);",
    );
    accepts(
        "platform",
        "/// Runs.\nfn init(&self);\n/// Runs.\nfn alloc(&self);",
    );
}

#[test]
fn a_member_cannot_take_the_method_every_module_class_has() {
    for member in [
        "/// Runs.\nfn java_script_stopped(&self);",
        "/// Changes.\n#[crosstive::event]\nfn java_script_stopped(&self) -> u8;",
    ] {
        let error = clash("platform", member);
        assert!(
            error.starts_with("Member name `java_script_stopped` is taken by the generated bridge"),
            "{error}"
        );
        accepts("rust", member);
    }
}

#[test]
fn a_member_cannot_take_a_name_an_event_has() {
    const EVENT: &str = "/// Changes.\n#[crosstive::event]\nfn changed(&self) -> u8;\n";
    for name in ["changed_subscribe", "changed_unsubscribe", "on_changed"] {
        for kind in ["rust", "platform"] {
            let error = clash(kind, &format!("{EVENT}/// Runs.\nfn {name}(&self);"));
            assert!(
                error.starts_with(&format!(
                    "Member name `{name}` is taken by event `changed` at "
                )),
                "{error}"
            );
        }
    }
    // Declared first, the member has the name and the event clashes with it.
    let error = clash(
        "rust",
        &format!("/// Runs.\nfn on_changed(&self);\n{EVENT}"),
    );
    assert!(
        error.starts_with("Member name `changed` is taken by member `on_changed` at "),
        "{error}"
    );
    accepts("rust", &format!("{EVENT}/// Runs.\nfn subscribe(&self);"));
}

#[test]
fn two_members_cannot_share_a_name_in_another_language() {
    let members = "/// Runs.\nfn step1(&self);\n/// Runs.\nfn step_1(&self);";
    for kind in ["rust", "platform"] {
        let error = clash(kind, members);
        assert!(
            error.starts_with("Member name `step_1` is taken by member `step1` at "),
            "{error}"
        );
    }
}

#[test]
fn an_event_cannot_take_a_static_of_the_rust_glue() {
    let event = "/// Changes.\n#[crosstive::event]\nfn module(&self) -> u8;";
    let error = clash("rust", event);
    assert!(
        error.starts_with("Member name `module` is taken by the generated bridge"),
        "{error}"
    );
    accepts("platform", event);
    accepts("rust", "/// Runs.\nfn module(&self);");
}

#[test]
fn platform_attribute_and_suffix_must_agree() {
    assert!(
        first_error("/// Gets.\n#[crosstive::platforms(ios)]\nfn idfv(&self) -> String;")
            .contains("must end in `_ios`")
    );
    assert!(
        first_error("/// Gets.\nfn idfv_ios(&self) -> String;").contains("is not limited to `ios`")
    );
    assert!(
        first_error("/// Gets.\n#[crosstive::platforms(windows)]\nfn get(&self);")
            .contains("Unknown platform `windows`")
    );
    let module = parse(&module_with(
        "/// Gets.\n#[crosstive::platforms(ios)]\nfn idfv_ios(&self) -> String;\n\
         /// Gets.\n#[crosstive::platforms(ios, android, tvos, web)]\nfn every(&self);",
    ))
    .expect("the spec is valid");
    assert_eq!(
        module.members[0].platforms.as_deref(),
        Some(&["ios".to_owned()][..])
    );
    // Naming every module platform is the same as naming none.
    assert_eq!(module.members[1].platforms, None);
}

#[test]
fn rejects_reserved_and_recursive_names() {
    let reserved = "/// Demo.\n#[crosstive::module(kind = \"rust\")]\npub trait Demo {\n/// Gets.\nfn get(&self) -> Result<u8, DemoError>;\n}\n\
        /// Demo error.\n#[crosstive::error]\npub enum DemoError {\n/// It failed.\nFailed { code: u8 } }\n";
    assert!(
        parse(reserved).unwrap_err()[0]
            .contains("Field name `code` in variant `Failed` is reserved")
    );
    let recursive = "/// Demo.\n#[crosstive::module(kind = \"rust\")]\npub trait Demo {\n/// Gets.\nfn get(&self) -> Node;\n}\n\
        /// Node.\n#[crosstive::record]\npub struct Node { pub children: Vec<Node> }\n";
    assert!(parse(recursive).unwrap_err()[0].contains("Type `Node` contains itself"));
    let taken = "/// Demo.\n#[crosstive::module(kind = \"rust\")]\npub trait Demo {\n/// Gets.\nfn get(&self) -> Json;\n}\n\
        /// Json.\n#[crosstive::record]\npub struct Json { pub text: String }\n";
    assert_eq!(
        parse(taken).unwrap_err()[0],
        "Type name `Json` is taken by `crosstive::Json` at modules/demo/spec/src/lib.rs:9:12."
    );
}

#[test]
fn reports_every_error_in_one_run() {
    let errors = parse(&module_with(
        "fn a(&self, x: &str);\n/// B.\nfn b(&self) -> usize;",
    ))
    .expect_err("the spec is invalid");
    assert_eq!(errors.len(), 3, "{errors:#?}");
}

#[test]
fn requires_exactly_one_module() {
    let errors = parse("/// Item.\n#[crosstive::record]\npub struct Item { pub id: u32 }\n")
        .expect_err("the spec is invalid");
    assert!(errors[0].contains("No `#[crosstive::module]` trait found"));
}

#[test]
fn module_name_must_match_the_trait() {
    let errors = parse(
        "/// Demo.\n#[crosstive::module(name = \"Other\", kind = \"rust\")]\npub trait Demo {\n\
         /// Pings.\nfn ping(&self);\n}\n",
    )
    .expect_err("the spec is invalid");
    assert_eq!(
        errors[0],
        "Module name `Other` must match the trait name `Demo` at modules/demo/spec/src/lib.rs:2:1. \
         Generated code refers to the trait by the module name."
    );
}

/// A platform module `Demo` with a view `Badge`, whose trait holds `members`.
fn view_with(module: &str, attributes: &str, members: &str) -> String {
    format!(
        "/// Demo.\n#[crosstive::module({module})]\npub trait Demo {{}}\n\
         /// Badge.\n#[crosstive::view(name = \"Badge\", props = BadgeProps)]\n{attributes}\
         pub trait Badge {{\n{members}\n}}\n\
         /// Badge props.\n#[crosstive::record]\npub struct BadgeProps {{ pub text: String, pub hint: Option<String> }}\n\
         /// A tap.\n#[crosstive::record]\npub struct Tap {{ pub count: u32 }}\n"
    )
}

const PLATFORM: &str = "kind = \"platform\"";

fn view_error(module: &str, attributes: &str, members: &str) -> String {
    let errors = parse(&view_with(module, attributes, members)).expect_err("the spec is invalid");
    errors.into_iter().next().expect("at least one error")
}

#[test]
fn parses_a_view() {
    let module = parse(&view_with(
        PLATFORM,
        "#[crosstive::platforms(ios, android)]\n",
        "/// Shakes.\nfn shake(&self, times: u32);\n\
         /// Tapped.\n#[crosstive::event]\nfn tapped(&self) -> Tap;",
    ))
    .expect("the spec is valid");
    assert!(module.members.is_empty());
    let [view] = module.views.as_slice() else {
        panic!("one view, got {:#?}", module.views);
    };
    assert_eq!(
        (view.name.as_str(), view.props.as_str()),
        ("Badge", "BadgeProps")
    );
    assert_eq!(
        view.platforms.as_deref(),
        Some(&["android".to_owned(), "ios".to_owned()][..])
    );
    let kinds: Vec<_> = view.members.iter().map(|m| m.kind).collect();
    assert_eq!(kinds, [MemberKind::Sync, MemberKind::Event]);
    assert_eq!(view.members[1].returns, Type::Record { name: "Tap".into() });
}

#[test]
fn a_view_on_every_platform_of_the_module_is_not_limited() {
    let module = parse(&view_with(
        "kind = \"platform\", platforms(ios, android)",
        "#[crosstive::platforms(ios, android)]\n",
        "",
    ))
    .expect("the spec is valid");
    assert_eq!(module.views[0].platforms, None);
}

#[test]
fn a_command_returns_nothing() {
    for member in [
        "/// Counts.\nfn count(&self) -> u32;",
        "/// Loads.\nasync fn load(&self);",
    ] {
        assert!(
            view_error(PLATFORM, "", member).contains("must be a plain `fn` that returns nothing"),
            "{member}"
        );
    }
}

#[test]
fn props_name_a_record() {
    let spec = view_with(PLATFORM, "", "").replace("props = BadgeProps", "props = Tapp");
    assert!(parse(&spec).unwrap_err()[0].contains("`props` of view `Badge` must name a record"));
}

#[test]
fn a_prop_cannot_take_a_name_the_component_has() {
    let spec = view_with(
        PLATFORM,
        "",
        "/// Tapped.\n#[crosstive::event]\nfn tapped(&self) -> Tap;",
    )
    .replace("pub text: String", "pub style: String, pub on_tapped: bool");
    let errors = parse(&spec).unwrap_err();
    assert!(
        errors[0].contains("Prop `style` of view `Badge`"),
        "{errors:#?}"
    );
    assert!(
        errors[1].contains("Prop `onTapped` of view `Badge`"),
        "{errors:#?}"
    );
}

#[test]
fn a_view_needs_a_platform_module() {
    let error = view_error("kind = \"rust\"", "", "");
    assert!(
        error.contains("View `Badge` is in a module implemented in Rust"),
        "{error}"
    );
}

#[test]
fn a_view_targets_only_the_platforms_of_its_module() {
    let error = view_error(
        "kind = \"platform\", platforms(ios)",
        "#[crosstive::platforms(ios, web)]\n",
        "",
    );
    assert!(
        error.contains("View `Badge` targets `web`, which the module does not"),
        "{error}"
    );
}

#[test]
fn a_module_needs_a_member_or_a_view() {
    let errors = parse("/// Demo.\n#[crosstive::module(kind = \"platform\")]\npub trait Demo {}\n")
        .expect_err("the spec is invalid");
    assert!(
        errors[0].contains("A module needs at least one member"),
        "{errors:#?}"
    );
}

#[test]
fn a_member_cannot_take_a_name_a_view_has() {
    let with = |member: &str| {
        view_with(PLATFORM, "", "").replace(
            "pub trait Demo {}",
            &format!("pub trait Demo {{\n/// Runs.\nfn {member}(&self);\n}}"),
        )
    };
    for (name, owner) in [
        ("view_attach", "the generated bridge"),
        ("view_detach", "the generated bridge"),
        ("badge_view_props", "a view of the module"),
    ] {
        let errors = parse(&with(name)).expect_err("the spec is invalid");
        assert!(
            errors[0].starts_with(&format!("Member name `{name}` is taken by {owner} at ")),
            "{errors:#?}"
        );
    }
    parse(&with("attach")).expect("the spec is valid");
}

#[test]
fn a_variant_of_an_error_says_what_went_wrong() {
    let spec = module_with("/// Gets.\nfn get(&self) -> Result<u8, DemoError>;")
        .replace("/// It failed.\n", "");
    let errors = parse(&spec).expect_err("the spec is invalid");
    assert!(
        errors[0].starts_with("A variant of an error has no documentation"),
        "{}",
        errors[0]
    );
}

#[test]
fn a_type_cannot_take_the_name_of_the_rows_a_caller_types() {
    let row = "\n/// Row.\n#[crosstive::record]\npub struct Row { pub id: u8 }\n";
    let query = "/// Asks.\nfn query(&self) -> Vec<HashMap<String, crosstive::Json>>;";
    let errors = parse(&(module_with(query) + row)).expect_err("the spec is invalid");
    assert!(
        errors[0].starts_with("Type name `Row` is taken"),
        "{}",
        errors[0]
    );
    // An event's rows have no type of the caller's.
    let event = "/// Tells.\n#[crosstive::event]\nfn queried(&self) -> Vec<HashMap<String, crosstive::Json>>;";
    parse(&(module_with(event) + row)).expect("the spec is valid");
}
