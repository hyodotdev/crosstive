//! `crosstive init --role`: a Markdown brief for an AI coding agent.

use serde_json::json;

use crate::cli::Invocation;
use crate::output::{Failure, Outcome};

/// Role and its brief. `cli::ROLES` lists the same roles for the parser.
const BRIEFS: &[(&str, &str)] = &[
    ("app", include_str!("../../briefs/app.md")),
    (
        "module-author",
        include_str!("../../briefs/module-author.md"),
    ),
];

pub fn run(invocation: &Invocation) -> Result<Outcome, Failure> {
    let role = invocation
        .value("role")
        .expect("the parser requires --role");
    let (_, brief) = BRIEFS
        .iter()
        .find(|(known, _)| *known == role)
        .expect("the parser accepts only known roles");
    Ok(Outcome::new(
        json!({ "role": role, "brief": brief }),
        *brief,
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_role_has_a_brief() {
        let roles: Vec<&str> = BRIEFS.iter().map(|(role, _)| *role).collect();
        assert_eq!(roles, crate::cli::ROLES);
        for (role, brief) in BRIEFS {
            assert!(brief.starts_with("# "), "{role}");
        }
    }
}
