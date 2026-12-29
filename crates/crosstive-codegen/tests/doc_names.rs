//! JavaScript developers read the names they write, not the ones of the spec.

use crosstive_codegen::{Declaration, SourceFile, generate, parse_spec};

const SPEC: &str = "/// Demo.\n#[crosstive::module(kind = \"platform\", platforms(android, ios))]\n\
    pub trait Demo {\n\
    /// Call `request_permission` first, and `add_ios(max_age)` on iOS. `account_email` is no name.\n\
    /// `None` keeps it, and `changed` tells the rest with `NotAsked` or `Access::Image`.\n\
    async fn request_permission(&self, max_age: Option<f64>) -> Access;\n\
    /// Adds.\n#[crosstive::platforms(ios)]\nasync fn add_ios(&self);\n\
    /// Changes.\n#[crosstive::event]\nfn changed(&self) -> Access;\n}\n\
    /// Access.\n#[crosstive::enumeration]\npub enum Access {\n/// Yes.\nGranted,\n/// No.\nNotAsked,\n/// Some.\nImage,\n}\n";

#[test]
fn docs_spell_names_as_javascript_does() {
    let files = [SourceFile {
        path: "modules/demo/spec/src/lib.rs".into(),
        text: SPEC.into(),
    }];
    let module =
        parse_spec(&files).unwrap_or_else(|errors| panic!("the spec is valid: {errors:?}"));
    let outputs = generate(&module, &Declaration::default());
    for path in ["src/index.ts", "types/index.d.ts", "generated/reference.md"] {
        let output = outputs.iter().find(|output| output.path == path);
        let text = &output.unwrap_or_else(|| panic!("no {path}")).content;
        for part in [
            "Call `requestPermission` first, and `addIOS(maxAge)` on iOS. `account_email` is no name.",
            "`null` keeps it, and `onChanged` tells the rest with `\"not-asked\"` or `\"image\"`.",
        ] {
            assert!(text.contains(part), "{path} lacks {part}:\n{text}");
        }
    }
}
