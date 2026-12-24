//! A view limited to some platforms is generated only where it is drawn.

use crosstive_codegen::{Declaration, SourceFile, generate, parse_spec};

const SPEC: &str = "/// Demo.\n#[crosstive::module(kind = \"platform\")]\npub trait Demo {\n\
    /// Pings.\nfn ping(&self);\n}\n\
    /// Badge.\n#[crosstive::view(name = \"Badge\", props = BadgeProps)]\n\
    #[crosstive::platforms(ios)]\npub trait Badge {\n\
    /// Shakes.\nfn shake(&self);\n\
    /// Tapped.\n#[crosstive::event]\nfn tapped(&self) -> Tap;\n}\n\
    /// Badge props.\n#[crosstive::record]\npub struct BadgeProps { pub text: String }\n\
    /// A tap.\n#[crosstive::record]\npub struct Tap { pub count: u32 }\n";

fn output(path: &str) -> Option<String> {
    let files = [SourceFile {
        path: "modules/demo/spec/src/lib.rs".into(),
        text: SPEC.into(),
    }];
    let module = parse_spec(&files).expect("the spec is valid");
    generate(&module, &Declaration::default())
        .into_iter()
        .find(|output| output.path == path)
        .map(|output| output.content)
}

#[test]
fn only_the_platforms_of_a_view_draw_it() {
    let facade = output("src/index.ts").expect("a facade");
    assert!(facade.contains("platforms: ['ios'],"), "{facade}");
    assert!(facade.contains("Available on iOS only."), "{facade}");
    // The hidden members are not part of the module's interface.
    assert!(!facade.contains("badgeViewProps("), "{facade}");

    let swift = output("generated/ios/DemoBridge.swift").expect("a Swift bridge");
    assert!(
        swift.contains("#if os(iOS)\nprivate let badgeViews"),
        "{swift}"
    );
    assert!(
        swift.contains("#if os(iOS)\n    case \"Badge\": return badgeViews\n#endif"),
        "{swift}"
    );

    let view = output("generated/ios/CrosstiveDemoViewComponentView.mm").expect("a container");
    assert!(
        view.contains("#define CROSSTIVE_HAS_VIEWS (CROSSTIVE_PLATFORM_IOS)"),
        "{view}"
    );

    let kotlin = output("generated/android/kotlin/DemoBridge.kt").expect("a Kotlin bridge");
    assert!(!kotlin.contains("ViewHost"), "{kotlin}");
    let package = output("generated/android/kotlin/DemoPackage.kt").expect("a package");
    assert!(!package.contains("createViewManagers"), "{package}");
    let config = output("react-native.config.js").expect("an autolinking config");
    assert!(!config.contains("componentDescriptors"), "{config}");

    let web = output("generated/web/Demo.ts").expect("web glue");
    assert!(!web.contains("views:"), "{web}");
}

#[test]
fn a_module_without_views_has_no_container() {
    let files = [SourceFile {
        path: "modules/demo/spec/src/lib.rs".into(),
        text: SPEC[..SPEC.find("/// Badge.").expect("the view")].into(),
    }];
    let module = parse_spec(&files).expect("the spec is valid");
    let paths: Vec<String> = generate(&module, &Declaration::default())
        .into_iter()
        .map(|output| output.path)
        .collect();
    assert!(
        !paths.iter().any(|path| path.contains("View")),
        "{paths:#?}"
    );
}
