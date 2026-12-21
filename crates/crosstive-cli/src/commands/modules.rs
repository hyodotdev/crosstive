//! `crosstive modules list`: the Crosstive modules an app has installed.

use serde_json::json;

use crate::cli::Invocation;
use crate::output::{Failure, Outcome};
use crate::project;

pub fn list(invocation: &Invocation) -> Result<Outcome, Failure> {
    let modules = project::installed_modules(&invocation.root())?;
    let mut text = String::new();
    let mut data = Vec::new();
    for module in &modules {
        let kind = serde_json::to_value(module.ir.kind).expect("a kind serializes");
        let kind = kind.as_str().expect("a kind is a string");
        let requirements = module.requirements();
        text.push_str(&format!(
            "{} {} ({kind}, {})\n",
            module.package,
            module.version,
            module.ir.platforms.join(" + ")
        ));
        for requirement in &requirements {
            text.push_str(&format!(
                "  {} needs {} for {}\n",
                requirement.platform,
                requirement.value,
                requirement.members.join(", ")
            ));
        }
        data.push(json!({
            "package": module.package,
            "version": module.version,
            "name": module.ir.name,
            "kind": kind,
            "status": module.declaration.status,
            "platforms": module.ir.platforms,
            "requires": requirements
                .iter()
                .map(|requirement| json!({
                    "platform": requirement.platform,
                    "value": requirement.value,
                    "members": requirement.members,
                }))
                .collect::<Vec<_>>(),
        }));
    }
    if modules.is_empty() {
        text.push_str("No Crosstive module is installed.\n");
    }
    Ok(Outcome::new(json!({ "modules": data }), text))
}
