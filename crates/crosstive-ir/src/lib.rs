//! Language-neutral description of a module spec.
//!
//! The generator parses a spec crate into a [`Module`], commits it as
//! `spec.ir.json`, and hands it to every language plugin. Names keep their
//! Rust spelling; each plugin applies its own case rules.

use serde::{Deserialize, Serialize};

mod platform;

pub use platform::{PLATFORMS, Platform, platform};

/// Bumped when the JSON shape changes incompatibly.
pub const IR_VERSION: u32 = 1;

/// One module: its members and every type they use.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Module {
    pub ir_version: u32,
    /// `PascalCase` name from `#[crosstive::module(name = "...")]`.
    pub name: String,
    pub kind: ModuleKind,
    /// Platform ids this module targets, sorted.
    pub platforms: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub docs: Option<String>,
    pub members: Vec<Member>,
    /// Views the module draws, declared with `#[crosstive::view]`.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub views: Vec<View>,
    pub records: Vec<Record>,
    pub enums: Vec<Enum>,
    pub errors: Vec<Enum>,
}

/// A native view: a React component in JavaScript, a view class on a platform.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct View {
    /// `PascalCase` name from `#[crosstive::view(name = "...")]`.
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub docs: Option<String>,
    /// Name of the record whose fields are the view's props.
    pub props: String,
    /// Commands, which are sync members that return nothing, and events.
    pub members: Vec<Member>,
    /// Platform ids that draw this view; absent means all of the module's
    /// platforms.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub platforms: Option<Vec<String>>,
}

impl View {
    /// Whether `platform` draws this view.
    pub fn runs_on(&self, platform: &str) -> bool {
        match &self.platforms {
            Some(list) => list.iter().any(|p| p == platform),
            None => true,
        }
    }

    /// What the app calls on one view.
    pub fn commands(&self) -> impl Iterator<Item = &Member> {
        self.members.iter().filter(|m| m.kind != MemberKind::Event)
    }

    /// What one view reports.
    pub fn events(&self) -> impl Iterator<Item = &Member> {
        self.members.iter().filter(|m| m.kind == MemberKind::Event)
    }
}

/// Where a module's implementation lives.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ModuleKind {
    /// Implemented once in Rust.
    Rust,
    /// Implemented per platform in that platform's language.
    Platform,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Member {
    /// `snake_case` name as written in the spec.
    pub name: String,
    pub kind: MemberKind,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub docs: Option<String>,
    pub params: Vec<Field>,
    /// Return type; the event payload for an event.
    pub returns: Type,
    /// Name of the error type when the member returns `Result`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    /// Platform ids that implement this member; absent means all of the
    /// module's platforms.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub platforms: Option<Vec<String>>,
    /// Native requirements declared with `#[crosstive::requires]`.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub requires: Vec<Requirement>,
}

impl Member {
    /// Whether `platform` must implement this member.
    pub fn runs_on(&self, platform: &str) -> bool {
        match &self.platforms {
            Some(list) => list.iter().any(|p| p == platform),
            None => true,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum MemberKind {
    /// Returns on the calling thread.
    Sync,
    /// Completes later; a `Promise` in JavaScript.
    Async,
    /// A stream of values listeners subscribe to.
    Event,
}

/// A permission or manifest key a member needs on one platform.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Requirement {
    pub platform: String,
    pub value: String,
}

/// A named, typed slot: a parameter, a record field, or a variant field.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Field {
    pub name: String,
    #[serde(rename = "type")]
    pub ty: Type,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub docs: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Record {
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub docs: Option<String>,
    pub fields: Vec<Field>,
}

/// An enum or an error: variants with optional named fields.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Enum {
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub docs: Option<String>,
    pub variants: Vec<Variant>,
}

impl Enum {
    /// True when no variant carries data.
    pub fn is_plain(&self) -> bool {
        self.variants.iter().all(|v| v.fields.is_empty())
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Variant {
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub docs: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub fields: Vec<Field>,
}

/// Every type a spec can name.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Type {
    Unit,
    Bool,
    I8,
    I16,
    I32,
    I64,
    U8,
    U16,
    U32,
    U64,
    F32,
    F64,
    String,
    /// `Vec<u8>`; an `ArrayBuffer` in JavaScript.
    Bytes,
    Option {
        of: Box<Type>,
    },
    List {
        of: Box<Type>,
    },
    /// `HashMap<String, T>`.
    Map {
        of: Box<Type>,
    },
    Record {
        name: String,
    },
    Enum {
        name: String,
    },
    /// `crosstive::Json`: a value whose shape the spec does not fix.
    Json,
}

impl Type {
    /// True for types passed across the native boundary as plain arguments.
    /// Every other type crosses as wire bytes.
    pub fn is_direct(&self) -> bool {
        !matches!(
            self,
            Type::Option { .. }
                | Type::List { .. }
                | Type::Map { .. }
                | Type::Record { .. }
                | Type::Enum { .. }
                | Type::Json
        )
    }

    /// True for the fixed-width number types and `bool`.
    pub fn is_scalar(&self) -> bool {
        self.is_direct() && !matches!(self, Type::Unit | Type::String | Type::Bytes)
    }
}

impl Module {
    /// Serializes with stable formatting for the committed snapshot.
    pub fn to_json(&self) -> String {
        let mut text = serde_json::to_string_pretty(self).expect("IR serializes");
        text.push('\n');
        text
    }

    pub fn from_json(text: &str) -> Result<Self, serde_json::Error> {
        serde_json::from_str(text)
    }

    pub fn record(&self, name: &str) -> Option<&Record> {
        self.records.iter().find(|r| r.name == name)
    }

    /// Looks up an enum or an error by name.
    pub fn enumeration(&self, name: &str) -> Option<&Enum> {
        self.enums
            .iter()
            .chain(&self.errors)
            .find(|e| e.name == name)
    }

    /// Members that `platform` must implement.
    pub fn members_on<'a>(&'a self, platform: &'a str) -> impl Iterator<Item = &'a Member> {
        self.members.iter().filter(move |m| m.runs_on(platform))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn round_trips_through_json() {
        let module = Module {
            ir_version: IR_VERSION,
            name: "Kv".into(),
            kind: ModuleKind::Rust,
            platforms: vec!["android".into(), "ios".into()],
            docs: Some("Key-value storage.".into()),
            members: vec![Member {
                name: "get".into(),
                kind: MemberKind::Sync,
                docs: None,
                params: vec![Field {
                    name: "key".into(),
                    ty: Type::String,
                    docs: None,
                }],
                returns: Type::Option {
                    of: Box::new(Type::String),
                },
                error: Some("KvError".into()),
                platforms: None,
                requires: vec![],
            }],
            views: vec![],
            records: vec![],
            enums: vec![],
            errors: vec![Enum {
                name: "KvError".into(),
                docs: None,
                variants: vec![Variant {
                    name: "Corrupted".into(),
                    docs: None,
                    fields: vec![],
                }],
            }],
        };
        let json = module.to_json();
        assert!(json.contains("\"irVersion\": 1"));
        assert!(json.contains("\"kind\": \"option\""));
        assert!(
            !json.contains("views"),
            "a module without views keeps its snapshot"
        );
        assert_eq!(Module::from_json(&json).unwrap(), module);
    }

    #[test]
    fn compound_types_are_not_direct() {
        assert!(Type::String.is_direct());
        assert!(Type::Bytes.is_direct());
        assert!(
            !Type::List {
                of: Box::new(Type::U8)
            }
            .is_direct()
        );
        assert!(!Type::Json.is_direct());
        assert!(Type::U64.is_scalar());
        assert!(!Type::String.is_scalar());
    }
}
