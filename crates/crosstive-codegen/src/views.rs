//! How a view crosses to native code: through members of its module that no
//! developer sees, addressed by the id its React component chose. The C ABI,
//! the JSI glue, and the JNI glue treat them as ordinary members.

use crosstive_ir::{Field, Member, MemberKind, Module, PLATFORMS, Platform, Record, Type, View};

use crate::names::{pascal, snake};

/// Language of the platform where React itself draws a view.
const WEB_LANGUAGE: &str = "typescript";

/// Parameter that names the view instance in every hidden member.
const ID: &str = "view_id";

/// What a hidden member does for its view.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Role<'a> {
    /// Sends the props record.
    Props,
    /// Says the React component is gone.
    Drop,
    /// Calls a command.
    Command(&'a Member),
    /// Carries an event of every instance, each value with its view's id.
    Event(&'a Member),
}

/// One hidden member, and the view member it stands for.
#[derive(Debug, Clone)]
pub struct Hidden<'a> {
    pub view: &'a View,
    pub role: Role<'a>,
    pub member: Member,
}

/// `Swatch` → `swatch_view_props`.
pub fn member_name(view: &View, role: Role<'_>) -> String {
    let view = snake(&view.name);
    match role {
        Role::Props => format!("{view}_view_props"),
        Role::Drop => format!("{view}_view_drop"),
        Role::Command(command) => format!("{view}_view_call_{}", command.name),
        Role::Event(event) => format!("{view}_view_event_{}", event.name),
    }
}

/// The record an event crosses in: the view's id and the value it emitted.
pub fn event_record(view: &View, event: &Member) -> String {
    format!("{}{}Event", view.name, pascal(&event.name))
}

/// Type of the handlers a view's component takes: `SwatchEvents`.
pub fn events_type(view: &View) -> String {
    format!("{}Events", view.name)
}

/// Type of what a `ref` to a view's component holds: `SwatchHandle`.
pub fn handle_type(view: &View) -> String {
    format!("{}Handle", view.name)
}

/// The platforms that draw `view`, or `None` when all of the module's do.
fn platforms(module: &Module, view: &View) -> Option<Vec<String>> {
    view.platforms
        .clone()
        .filter(|list| *list != module.platforms)
}

fn id_field() -> Field {
    Field {
        name: ID.into(),
        ty: Type::I32,
        docs: None,
    }
}

fn hidden_member(module: &Module, view: &View, role: Role<'_>) -> Member {
    let mut params = vec![id_field()];
    let mut returns = Type::Unit;
    let mut kind = MemberKind::Sync;
    match role {
        Role::Props => params.push(Field {
            name: "props".into(),
            ty: Type::Record {
                name: view.props.clone(),
            },
            docs: None,
        }),
        Role::Drop => {}
        Role::Command(command) => params.extend(command.params.iter().cloned()),
        Role::Event(event) => {
            params.clear();
            kind = MemberKind::Event;
            returns = Type::Record {
                name: event_record(view, event),
            };
        }
    }
    Member {
        name: member_name(view, role),
        kind,
        docs: None,
        params,
        returns,
        error: None,
        platforms: platforms(module, view),
        requires: Vec::new(),
    }
}

/// The hidden members of every view of `module`, in declaration order.
pub fn hidden(module: &Module) -> Vec<Hidden<'_>> {
    let mut all = Vec::new();
    for view in &module.views {
        let roles = [Role::Props, Role::Drop]
            .into_iter()
            .chain(view.members.iter().map(|member| match member.kind {
                MemberKind::Event => Role::Event(member),
                MemberKind::Sync | MemberKind::Async => Role::Command(member),
            }));
        for role in roles {
            all.push(Hidden {
                view,
                role,
                member: hidden_member(module, view, role),
            });
        }
    }
    all
}

/// The record a hidden event member carries for `event`. An event without a
/// value carries the view's id alone.
pub fn hidden_record(view: &View, event: &Member) -> Record {
    Record {
        name: event_record(view, event),
        docs: None,
        fields: [ID, "value"]
            .into_iter()
            .zip([Type::I32, event.returns.clone()])
            .filter(|(_, ty)| *ty != Type::Unit)
            .map(|(name, ty)| Field {
                name: name.into(),
                ty,
                docs: None,
            })
            .collect(),
    }
}

/// The records hidden event members carry, in declaration order.
pub fn hidden_records(module: &Module) -> Vec<Record> {
    module
        .views
        .iter()
        .flat_map(|view| view.events().map(|event| hidden_record(view, event)))
        .collect()
}

/// `module` as the native boundary sees it: every view turned into members
/// and the records they carry. A module without views comes back unchanged.
pub fn lower(module: &Module) -> Module {
    let mut lowered = module.clone();
    lowered
        .members
        .extend(hidden(module).into_iter().map(|hidden| hidden.member));
    lowered.records.extend(hidden_records(module));
    lowered
}

/// Whether `platform` draws `view`. One the module skips draws none.
pub fn draws(module: &Module, view: &View, platform: &str) -> bool {
    module.platforms.iter().any(|id| id == platform) && view.runs_on(platform)
}

/// Whether `platform` draws any view of `module`.
pub fn drawn_on(module: &Module, platform: &str) -> bool {
    module
        .views
        .iter()
        .any(|view| draws(module, view, platform))
}

/// The platforms that draw `view`, in registry order.
pub fn drawn_by(module: &Module, view: &View) -> Vec<&'static Platform> {
    PLATFORMS
        .iter()
        .filter(|p| draws(module, view, p.id))
        .collect()
}

/// Prop that takes the handler of `event`: `onPressed`.
pub fn handler_name(event: &Member) -> String {
    format!("on{}", pascal(&event.name))
}

/// Whether a platform that renders with Fabric draws a view of `module`, so
/// the module needs its container component.
pub fn has_container(module: &Module) -> bool {
    PLATFORMS
        .iter()
        .any(|p| p.language != WEB_LANGUAGE && drawn_on(module, p.id))
}

/// Name of the container component React Native mounts for the views of
/// `module`: `CrosstiveSwatchesView`.
pub fn container_name(module: &Module) -> String {
    format!("Crosstive{}View", module.name)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crosstive_ir::{IR_VERSION, ModuleKind};

    fn member(name: &str, kind: MemberKind, returns: Type) -> Member {
        Member {
            name: name.into(),
            kind,
            docs: None,
            params: Vec::new(),
            returns,
            error: None,
            platforms: None,
            requires: Vec::new(),
        }
    }

    fn module() -> Module {
        Module {
            ir_version: IR_VERSION,
            name: "Swatches".into(),
            kind: ModuleKind::Platform,
            platforms: vec!["android".into(), "ios".into()],
            docs: None,
            members: Vec::new(),
            views: vec![View {
                name: "Swatch".into(),
                docs: None,
                props: "SwatchProps".into(),
                members: vec![
                    member("flash", MemberKind::Sync, Type::Unit),
                    member("pressed", MemberKind::Event, Type::F64),
                ],
                platforms: Some(vec!["ios".into()]),
            }],
            records: Vec::new(),
            enums: Vec::new(),
            errors: Vec::new(),
        }
    }

    #[test]
    fn lowers_a_view_to_members() {
        let lowered = lower(&module());
        let names: Vec<_> = lowered.members.iter().map(|m| m.name.as_str()).collect();
        assert_eq!(
            names,
            [
                "swatch_view_props",
                "swatch_view_drop",
                "swatch_view_call_flash",
                "swatch_view_event_pressed"
            ]
        );
        assert_eq!(lowered.members[0].params[0].ty, Type::I32);
        assert_eq!(lowered.members[0].platforms, Some(vec!["ios".into()]));
        assert_eq!(lowered.members[3].kind, MemberKind::Event);
        assert_eq!(lowered.records[0].name, "SwatchPressedEvent");
        assert_eq!(lowered.records[0].fields[1].ty, Type::F64);
    }

    #[test]
    fn says_where_views_are_drawn() {
        assert!(drawn_on(&module(), "ios"));
        assert!(!drawn_on(&module(), "android"));
        assert!(!drawn_on(&module(), "web"));
        assert!(has_container(&module()));
    }
}
