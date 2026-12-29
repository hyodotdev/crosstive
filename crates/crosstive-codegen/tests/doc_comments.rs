//! A doc comment that holds `/*` or `*/` does not end a generated block comment, or nest where the
//! language nests them.

use crosstive_codegen::{Declaration, SourceFile, generate, parse_spec};

const SPEC: &str = "/// Demo: `*/*`.\n#[crosstive::module(kind = \"platform\")]\npub trait Demo {\n\
    /// Picks `image/*`, then `*/`.\nfn pick(&self, options: Options) -> Kind;\n}\n\
    /// Options: `*/` and `/*`.\n#[crosstive::record]\npub struct Options {\n\
    /// Types such as `image/*`.\n/// A second line: `*/`.\npub types: Vec<String>,\n}\n\
    /// Kind: `/*`.\n#[crosstive::enumeration]\npub enum Kind {\n\
    /// Any: `*/*`.\nAny,\n/// Images: `image/*`.\nImage { /// Subtype: `*/`.\nsubtype: String },\n}\n";

/// The text with every complete block comment taken out. Those of Kotlin and Swift nest.
fn without_comments(text: &str, nests: bool) -> String {
    let mut out = String::new();
    let mut depth = 0;
    let mut rest = text;
    while let Some(c) = rest.chars().next() {
        let step = if rest.starts_with("/*") && (nests || depth == 0) {
            depth += 1;
            2
        } else if depth > 0 && rest.starts_with("*/") {
            depth -= 1;
            2
        } else {
            if depth == 0 {
                out.push(c);
            }
            c.len_utf8()
        };
        rest = &rest[step..];
    }
    assert_eq!(depth, 0, "a block comment stays open");
    out
}

#[test]
fn comment_delimiters_in_docs_stay_inside_the_comment() {
    let files = [SourceFile {
        path: "modules/demo/spec/src/lib.rs".into(),
        text: SPEC.into(),
    }];
    let module =
        parse_spec(&files).unwrap_or_else(|errors| panic!("the spec is valid: {errors:?}"));
    let mut seen = 0;
    for output in generate(&module, &Declaration::default()) {
        let is_code = [".ts", ".kt", ".swift", ".h", ".cpp", ".mm", ".rs"]
            .iter()
            .any(|end| output.path.ends_with(end));
        if !is_code {
            continue;
        }
        let nests = output.path.ends_with(".kt") || output.path.ends_with(".swift");
        let code = without_comments(&output.content, nests);
        // Swift writes docs as `///` lines, where the delimiters mean nothing.
        let code: String = code
            .lines()
            .filter(|l| !l.trim_start().starts_with("//"))
            .collect();
        for part in ["image/", "Subtype:", "A second line", "*/"] {
            assert!(
                !code.contains(part),
                "`{part}` left a comment in {}",
                output.path
            );
        }
        seen += usize::from(output.content.contains("image/"));
    }
    assert!(
        seen >= 3,
        "the docs reach TypeScript, Kotlin, and Swift: {seen}"
    );
}
