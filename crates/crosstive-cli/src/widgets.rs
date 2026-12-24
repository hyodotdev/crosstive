//! The widgets under `widgets` in `crosstive.json`: what each platform needs
//! to list them, for the module that says what they show.

use crate::config::{Config, Widget, WidgetSize};
use crate::native_project::android_string;
use crate::project::InstalledModule;
use crate::template::Rendered;

const MODULE: &str = "@crosstive/widgets";

/// The Swift file with the app's widgets, in the extension of the module.
pub const SWIFT_FILE: &str = "AppWidgets.swift";

/// The app's widgets, when the module that draws them is installed.
pub fn all<'a>(config: &'a Config, modules: &[InstalledModule]) -> &'a [Widget] {
    match modules.iter().any(|module| module.package == MODULE) {
        true => &config.widgets,
        false => &[],
    }
}

/// Whether `module` brings the extension that draws the widgets.
pub fn draws(module: &InstalledModule) -> bool {
    module.package == MODULE
}

pub fn swift_string(text: &str) -> String {
    format!("\"{}\"", text.replace('\\', "\\\\").replace('"', "\\\""))
}

fn swift_size(size: WidgetSize) -> &'static str {
    match size {
        WidgetSize::Small => ".systemSmall",
        WidgetSize::Medium => ".systemMedium",
        WidgetSize::Large => ".systemLarge",
        WidgetSize::ExtraLarge => ".systemExtraLarge",
        WidgetSize::LockCircle => ".accessoryCircular",
        WidgetSize::LockRectangle => ".accessoryRectangular",
        WidgetSize::LockLine => ".accessoryInline",
    }
}

pub fn swift(config: &Config) -> String {
    let list: String = config
        .widgets
        .iter()
        .map(|widget| format!("        {}HomeWidget()\n", widget.name))
        .collect();
    let widgets: String = config
        .widgets
        .iter()
        .map(|widget| {
            let sizes: Vec<_> = widget.sizes().iter().map(|size| swift_size(*size)).collect();
            format!(
                "\nstruct {0}HomeWidget: Widget {{\n    var body: some WidgetConfiguration {{\n        appWidget(\n            \"{0}\", title: {1}, description: {2},\n            sizes: [{3}])\n    }}\n}}\n",
                widget.name,
                swift_string(&widget.title),
                swift_string(widget.description.as_deref().unwrap_or_default()),
                sizes.join(", ")
            )
        })
        .collect();
    format!(
        "import SwiftUI\nimport WidgetKit\n\n@main\nstruct AppWidgets: WidgetBundle {{\n    var body: some Widget {{\n{list}    }}\n}}\n{widgets}"
    )
}

/// The size a launcher gives a widget, in dp and in cells.
fn android_size(size: WidgetSize) -> Option<(u32, u32, u32, u32)> {
    match size {
        WidgetSize::Small => Some((110, 110, 2, 2)),
        WidgetSize::Medium => Some((250, 110, 4, 2)),
        WidgetSize::Large => Some((250, 250, 4, 4)),
        _ => None,
    }
}

/// The widgets that Android has, which knows no Lock Screen sizes, with their sizes.
fn on_android<'a>(
    config: &'a Config,
    modules: &[InstalledModule],
) -> impl Iterator<Item = (&'a Widget, Vec<(u32, u32, u32, u32)>)> {
    all(config, modules).iter().filter_map(|widget| {
        let sizes: Vec<_> = widget
            .sizes()
            .iter()
            .filter_map(|size| android_size(*size))
            .collect();
        (!sizes.is_empty()).then_some((widget, sizes))
    })
}

/// The `<receiver>` of each widget in the Android manifest.
pub fn android_receivers(config: &Config, modules: &[InstalledModule]) -> String {
    on_android(config, modules)
        .map(|(widget, _)| {
            format!(
                "      <receiver\n        android:name=\".{}HomeWidget\"\n        android:label=\"@string/{}_title\"\n        android:exported=\"true\">\n        <intent-filter>\n            <action android:name=\"android.appwidget.action.APPWIDGET_UPDATE\" />\n        </intent-filter>\n        <meta-data android:name=\"android.appwidget.provider\" android:resource=\"@xml/{}\" />\n      </receiver>\n",
                widget.name,
                resource(widget),
                resource(widget)
            )
        })
        .collect()
}

fn resource(widget: &Widget) -> String {
    format!("home_widget_{}", widget.name.to_ascii_lowercase())
}

/// The classes and resources of the widgets, under `android/`.
pub fn android_files(config: &Config, modules: &[InstalledModule]) -> Vec<Rendered> {
    let widgets: Vec<_> = on_android(config, modules).collect();
    if widgets.is_empty() {
        return Vec::new();
    }
    let main = "android/app/src/main";
    let file = |path: String, text: String| Rendered {
        path,
        bytes: text.into_bytes(),
        executable: false,
    };
    let package = config.android_package();
    let classes: String = widgets
        .iter()
        .map(|(widget, _)| format!("\nclass {0}HomeWidget : HomeWidget(\"{0}\")\n", widget.name))
        .collect();
    let texts: String = widgets
        .iter()
        .flat_map(|(widget, _)| {
            let description = widget.description.as_ref();
            [("title", Some(&widget.title)), ("description", description)]
                .into_iter()
                .filter_map(|(kind, text)| {
                    let (name, text) = (resource(widget), android_string(text?));
                    Some(format!(
                        "    <string name=\"{name}_{kind}\">{text}</string>\n"
                    ))
                })
        })
        .collect();
    let mut files = vec![
        file(
            format!("{main}/java/{}/AppWidgets.kt", package.replace('.', "/")),
            format!(
                "package {}\n\nimport io.github.hyodotdev.crosstive.widgets.HomeWidget\n{classes}",
                crate::native_project::kotlin_package(&package)
            ),
        ),
        file(
            format!("{main}/res/values/home_widgets.xml"),
            format!("<resources>\n{texts}</resources>\n"),
        ),
    ];
    for (widget, sizes) in &widgets {
        let (width, height, columns, rows) = sizes[0];
        let least = sizes.iter().fold((width, height), |(w, h), size| {
            (w.min(size.0), h.min(size.1))
        });
        let description = match widget.description {
            Some(_) => format!(
                "    android:description=\"@string/{}_description\"\n",
                resource(widget)
            ),
            None => String::new(),
        };
        let resize = match sizes.len() {
            1 => "none",
            _ => "horizontal|vertical",
        };
        files.push(file(
            format!("{main}/res/xml/{}.xml", resource(widget)),
            format!(
                "<appwidget-provider xmlns:android=\"http://schemas.android.com/apk/res/android\"\n{description}    android:initialLayout=\"@layout/crosstive_widget\"\n    android:minWidth=\"{width}dp\"\n    android:minHeight=\"{height}dp\"\n    android:minResizeWidth=\"{}dp\"\n    android:minResizeHeight=\"{}dp\"\n    android:resizeMode=\"{resize}\"\n    android:targetCellWidth=\"{columns}\"\n    android:targetCellHeight=\"{rows}\"\n    android:widgetCategory=\"home_screen\" />\n",
                least.0, least.1
            ),
        ));
    }
    files
}
