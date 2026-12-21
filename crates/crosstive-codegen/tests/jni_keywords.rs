//! A member named like a C++ keyword still gives JNI glue that compiles.

use crosstive_codegen::{Declaration, SourceFile, generate, parse_spec};

const SPEC: &str = "/// Demo.\n#[crosstive::module(kind = \"platform\")]\npub trait Demo {\n\
    /// Registers.\nfn register(&self);\n}\n";

#[test]
fn a_member_named_like_a_cpp_keyword_is_not_a_bare_field() {
    let files = [SourceFile {
        path: "modules/demo/spec/src/lib.rs".into(),
        text: SPEC.into(),
    }];
    let module = parse_spec(&files).expect("the spec is valid");
    let jni = generate(&module, &Declaration::default())
        .into_iter()
        .find(|output| output.path == "generated/android/jni/DemoJni.cpp")
        .expect("JNI glue")
        .content;
    assert!(jni.contains("  jmethodID register_;\n"), "{jni}");
    assert!(jni.contains("(b.cls, b.register_)"), "{jni}");
    assert!(
        jni.contains("GetStaticMethodID(cls, \"register\", \"()V\")"),
        "{jni}"
    );
}
