//! Runs a conformance suite from `packages/conformance/suites/` against a
//! Rust module implementation, without a device.
//!
//! The suites are the same files the TypeScript runner reads on a device, so
//! a value has the shape JavaScript sees: a record is an object with
//! camelCase keys, bytes are [`bytes`], a 64-bit integer is [`bigint`], and
//! an error is an object with its kebab-case `code` and its fields.

use std::collections::HashMap;
use std::fs;
use std::path::Path;

pub use serde_json::{Value, json};

/// What a member returned, or the error it failed with.
pub type Outcome = Result<Value, Value>;

/// Bytes as a suite spells them.
pub fn bytes(value: &[u8]) -> Value {
    let hex: String = value.iter().map(|byte| format!("{byte:02x}")).collect();
    json!({ "$bytes": hex })
}

/// A 64-bit integer as a suite spells it.
pub fn bigint(value: impl ToString) -> Value {
    json!({ "$bigint": value.to_string() })
}

/// Reads the bytes of a `$bytes` argument, or of a string argument as its
/// UTF-8 bytes, which is what JavaScript passes for a string.
pub fn bytes_arg(value: &Value) -> Vec<u8> {
    if let Some(text) = value.as_str() {
        return text.as_bytes().to_vec();
    }
    let hex = value["$bytes"].as_str().expect("a `$bytes` argument");
    (0..hex.len())
        .step_by(2)
        .map(|index| u8::from_str_radix(&hex[index..index + 2], 16).expect("hex digits"))
        .collect()
}

/// Reads a string argument.
pub fn string_arg(value: &Value) -> String {
    value.as_str().expect("a string argument").to_owned()
}

/// Runs every case of the suite for `module` and panics with the failures.
///
/// `call` runs one member, named as TypeScript spells it, with the arguments
/// of the step. A case that needs something a host must arrange is skipped.
pub fn run(module: &str, mut call: impl FnMut(&str, &[Value]) -> Outcome) {
    let path = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../suites")
        .join(format!("{}.json", kebab(module)));
    let text = fs::read_to_string(&path).unwrap_or_else(|error| panic!("{path:?}: {error}"));
    let suite: Value = serde_json::from_str(&text).expect("the suite is JSON");

    let mut failures = Vec::new();
    for case in suite["cases"].as_array().expect("`cases` is an array") {
        if case.get("needs").is_some() {
            continue;
        }
        if let Some(wrong) = run_case(case, &mut call) {
            let name = case["name"].as_str().expect("a case has a name");
            failures.push(format!("{name}: {wrong}"));
        }
    }
    assert!(
        failures.is_empty(),
        "{module} does not conform:\n{}",
        failures.join("\n")
    );
}

/// `MediaLibrary` as its suite file names it: `media-library`.
fn kebab(module: &str) -> String {
    let mut name = String::new();
    for (index, c) in module.chars().enumerate() {
        if c.is_ascii_uppercase() && index > 0 {
            name.push('-');
        }
        name.push(c.to_ascii_lowercase());
    }
    name
}

/// Returns what is wrong with the first step that fails.
fn run_case(case: &Value, call: &mut impl FnMut(&str, &[Value]) -> Outcome) -> Option<String> {
    let steps = case["steps"].as_array().expect("`steps` is an array");
    let mut saved = HashMap::new();
    for (index, step) in steps.iter().enumerate() {
        let member = step["call"]
            .as_str()
            .expect("the Rust runner supports call steps only");
        let args: Vec<Value> = step
            .get("args")
            .and_then(Value::as_array)
            .map_or(&[][..], Vec::as_slice)
            .iter()
            .map(|arg| resolve(arg, &saved))
            .collect();
        let outcome = call(member, &args);
        if let (Ok(value), Some(name)) = (&outcome, step.get("saves").and_then(Value::as_str)) {
            saved.insert(name.to_owned(), value.clone());
        }
        let wrong = match (&outcome, step.get("throws"), step.get("returns")) {
            (Ok(_), None, None) => None,
            (Ok(value), None, Some(pattern)) if matches(pattern, value) => None,
            (Err(error), Some(pattern), _) if matches_error(pattern, error) => None,
            (_, Some(pattern), _) => Some(format!("want error {pattern}")),
            (_, None, pattern) => Some(format!("want {}", pattern.unwrap_or(&Value::Null))),
        };
        if let Some(wrong) = wrong {
            let got = match outcome {
                Ok(value) => format!("returned {value}"),
                Err(error) => format!("failed with {error}"),
            };
            return Some(format!("step {} ({member}) {got}, {wrong}", index + 1));
        }
    }
    None
}

/// `arg` with each `{"$saved": "name.field"}` replaced by what an earlier step
/// of the case saved.
fn resolve(arg: &Value, saved: &HashMap<String, Value>) -> Value {
    match arg {
        Value::Array(elements) => elements.iter().map(|e| resolve(e, saved)).collect(),
        Value::Object(fields) => match fields.get("$saved").and_then(Value::as_str) {
            Some(path) => {
                let mut parts = path.split('.');
                let name = parts.next().unwrap_or_default();
                let start = saved
                    .get(name)
                    .unwrap_or_else(|| panic!("no step saved {name}"));
                parts.fold(start.clone(), |value, field| value[field].clone())
            }
            None => fields
                .iter()
                .map(|(key, value)| (key.clone(), resolve(value, saved)))
                .collect(),
        },
        other => other.clone(),
    }
}

/// Whether `error` has the code and every field `pattern` names.
fn matches_error(pattern: &Value, error: &Value) -> bool {
    let fields = pattern.as_object().expect("`throws` is an object");
    fields.iter().all(|(field, pattern)| {
        error
            .get(field)
            .is_some_and(|value| matches(pattern, value))
    })
}

/// Whether `actual` is what `pattern` describes. The patterns are listed in
/// `packages/conformance/src/match.ts`.
fn matches(pattern: &Value, actual: &Value) -> bool {
    let Some(object) = pattern.as_object() else {
        return match (pattern.as_array(), actual.as_array()) {
            (Some(patterns), Some(values)) => {
                patterns.len() == values.len()
                    && patterns.iter().zip(values).all(|(p, v)| matches(p, v))
            }
            _ => pattern == actual,
        };
    };
    if object.contains_key("$bytes") || object.contains_key("$bigint") {
        return pattern == actual;
    }
    if let Some(kind) = object.get("$type").and_then(Value::as_str) {
        return match kind {
            "string" => actual.is_string(),
            "number" => actual.is_number(),
            "boolean" => actual.is_boolean(),
            "bigint" => actual.get("$bigint").is_some(),
            "bytes" => actual
                .get("$bytes")
                .and_then(Value::as_str)
                .is_some_and(|hex| {
                    object
                        .get("length")
                        .is_none_or(|length| length.as_u64() == Some(hex.len() as u64 / 2))
                }),
            other => panic!("unknown `$type`: {other}"),
        };
    }
    if let Some(patterns) = object.get("$unordered").and_then(Value::as_array) {
        let Some(values) = actual.as_array() else {
            return false;
        };
        let mut left: Vec<&Value> = values.iter().collect();
        return patterns.len() == values.len()
            && patterns.iter().all(|pattern| {
                let found = left.iter().position(|value| matches(pattern, value));
                found.map(|index| left.remove(index)).is_some()
            });
    }
    if let Some(pattern) = object.get("$contains") {
        return match (pattern, actual) {
            (Value::Array(patterns), Value::Array(values)) => patterns
                .iter()
                .all(|pattern| values.iter().any(|value| matches(pattern, value))),
            (Value::Object(patterns), Value::Object(fields)) => patterns
                .iter()
                .all(|(key, pattern)| fields.get(key).is_some_and(|value| matches(pattern, value))),
            (Value::String(part), Value::String(text)) => text.contains(part.as_str()),
            _ => false,
        };
    }
    if let Some(options) = object.get("$oneOf").and_then(Value::as_array) {
        return options.iter().any(|option| matches(option, actual));
    }
    actual.as_object().is_some_and(|fields| {
        fields.len() == object.len()
            && object
                .iter()
                .all(|(key, pattern)| fields.get(key).is_some_and(|value| matches(pattern, value)))
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn patterns_match_like_the_typescript_runner() {
        assert!(matches(&bytes(&[0xab, 1]), &json!({"$bytes": "ab01"})));
        assert!(matches(
            &json!({"$type": "bytes", "length": 2}),
            &bytes(&[0, 1])
        ));
        assert!(!matches(
            &json!({"$type": "bytes", "length": 3}),
            &bytes(&[0, 1])
        ));
        assert!(matches(&json!({"$type": "bigint"}), &bigint(u64::MAX)));
        assert!(!matches(&json!({"$type": "number"}), &json!("1")));
        assert!(matches(
            &json!({"$unordered": ["a", "b"]}),
            &json!(["b", "a"])
        ));
        assert!(!matches(
            &json!({"$unordered": ["a", "a"]}),
            &json!(["a", "b"])
        ));
        assert!(matches(&json!({"$contains": ["b"]}), &json!(["a", "b"])));
        assert!(!matches(&json!({"$contains": ["b"]}), &json!(["a"])));
        assert!(matches(
            &json!({"$contains": {"a": 1}}),
            &json!({"a": 1, "b": 2})
        ));
        assert!(!matches(&json!({"$contains": {"a": 1}}), &json!({"b": 2})));
        assert!(matches(&json!({"$contains": "b"}), &json!("abc")));
        assert!(!matches(&json!({"$contains": "b"}), &json!("ac")));
        assert!(matches(
            &json!({"$oneOf": [null, {"$type": "string"}]}),
            &Value::Null
        ));
        assert!(!matches(&json!({"a": 1}), &json!({"a": 1, "b": 2})));
        assert!(matches(&json!([1, [2]]), &json!([1, [2]])));
    }

    #[test]
    fn arguments_decode() {
        assert_eq!(bytes_arg(&bytes(&[0, 255])), [0, 255]);
        assert_eq!(string_arg(&json!("a")), "a");
    }

    #[test]
    fn suite_files_are_kebab_case() {
        assert_eq!(kebab("Kv"), "kv");
        assert_eq!(kebab("MediaLibrary"), "media-library");
    }

    #[test]
    fn saved_results_resolve() {
        let saved = HashMap::from([("file".to_owned(), json!({"id": 7}))]);
        assert_eq!(
            resolve(
                &json!([{"$saved": "file.id"}, {"a": {"$saved": "file"}}]),
                &saved
            ),
            json!([7, {"a": {"id": 7}}])
        );
    }

    #[test]
    #[should_panic(
        expected = "set stores a value and replaces it: step 3 (get) returned \"1\", want \"one\""
    )]
    fn a_wrong_result_names_the_step() {
        run("Kv", |member, _| match member {
            "get" => Ok(json!("1")),
            _ => Ok(Value::Null),
        });
    }
}
