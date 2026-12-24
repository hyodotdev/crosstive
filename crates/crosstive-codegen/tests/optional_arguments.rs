//! JavaScript may leave out the optional arguments at the end of a call.

use crosstive_codegen::{Declaration, SourceFile, generate, parse_spec};

const SPEC: &str = "/// Demo.\n#[crosstive::module(kind = \"platform\")]\npub trait Demo {\n\
    /// Reads.\nasync fn read(&self, text: String, voice: Option<String>, options: Options);\n\
    /// Starts.\nfn start(&self, options: Options);\n\
    /// Names.\nfn name(&self, voice: Option<String>, text: String);\n\
    /// Sends.\nfn send(&self, letter: Letter) -> Letter;\n}\n\
    /// Options.\n#[crosstive::record]\npub struct Options { pub rate: Option<f64>, pub pitch: Option<f64> }\n\
    /// Letter.\n#[crosstive::record]\npub struct Letter { pub to: Option<String>, pub note: Option<String> }\n";

fn output(path: &str) -> String {
    let files = [SourceFile {
        path: "modules/demo/spec/src/lib.rs".into(),
        text: SPEC.into(),
    }];
    let module = parse_spec(&files).unwrap_or_else(|errors| panic!("valid: {errors:?}"));
    generate(&module, &Declaration::default())
        .into_iter()
        .find(|output| output.path.ends_with(path))
        .unwrap_or_else(|| panic!("`{path}` is generated"))
        .content
}

#[test]
fn typescript_marks_the_ones_at_the_end() {
    let types = output("types/index.d.ts");
    for signature in [
        "read(text: string, voice?: string | null, options?: Options): Promise<void>;",
        "start(options?: Options): void;",
        // An optional one before a required one is passed.
        "name(voice: string | null, text: string): void;",
        // A record not named `options` is what the call is about.
        "send(letter: Letter): Letter;",
    ] {
        assert!(types.contains(signature), "`{signature}` in:\n{types}");
    }
}

#[test]
fn native_glue_fills_in_what_is_left_out() {
    let glue = output("CrosstiveDemo.cpp");
    for line in [
        "crosstive::requireArgs(rt, count, 1, \"Demo.read\");",
        "crosstive::optionalArg(rt, args, count, 1), a1, \"voice\");",
        "crosstive::optionsArg(rt, args, count, 2), a2, \"options\");",
        "crosstive::requireArgs(rt, count, 0, \"Demo.start\");",
        "crosstive::requireArgs(rt, count, 2, \"Demo.name\");",
        "crosstive::requireArgs(rt, count, 1, \"Demo.send\");",
    ] {
        assert!(glue.contains(line), "`{line}` in:\n{glue}");
    }
}

#[test]
fn a_record_javascript_only_passes_may_leave_out_fields() {
    let types = output("types/index.d.ts");
    assert!(types.contains("  rate?: number | null;"), "{types}");
    // A member returns this one, always with every field.
    assert!(types.contains("  to: string | null;"), "{types}");
}
