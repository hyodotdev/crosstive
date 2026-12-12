//! Golden test: every committed generated file matches what the generator
//! produces from its spec. `bun run generate` updates the files.

use std::path::Path;

use crosstive_codegen::workspace;

#[test]
fn committed_output_matches_the_generator() {
    let repo_root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
    let reports = workspace::run(&repo_root, true).expect("modules are readable");
    assert!(
        reports
            .iter()
            .any(|r| r.module.display.contains("fixtures")),
        "the fixture modules were not found"
    );
    let mut problems = Vec::new();
    for report in &reports {
        problems.extend(report.errors.iter().map(ToString::to_string));
        problems.extend(report.drift.iter().map(|drift| {
            format!(
                "{}/{} is {}",
                report.module.display,
                drift.path(),
                drift.label()
            )
        }));
    }
    assert!(
        problems.is_empty(),
        "run `bun run generate`:\n{}",
        problems.join("\n")
    );
}
