//! `crosstive create`: writes a new React Native app from the template.

use std::fs;
use std::path::Path;

use serde_json::json;

use crate::cli::{Invocation, PLATFORMS};
use crate::config::{self, Config};
use crate::native_project;
use crate::output::{Failure, Outcome};
use crate::registry;
use crate::template;

const ROUTER: &str = "@crosstive/router";

/// `my-app` → `MyApp`: the words of a directory name, joined in PascalCase.
fn app_name(directory: &str) -> String {
    directory
        .split(|c: char| !c.is_ascii_alphanumeric())
        .filter(|word| !word.is_empty())
        .map(|word| {
            let (first, rest) = word.split_at(1);
            first.to_ascii_uppercase() + rest
        })
        .collect()
}

/// `My App` → `my-app`: a valid npm package name.
fn package_name(directory: &str) -> String {
    directory
        .split(|c: char| !c.is_ascii_alphanumeric())
        .filter(|word| !word.is_empty())
        .map(str::to_ascii_lowercase)
        .collect::<Vec<_>>()
        .join("-")
}

/// The package manager that started this process, as npm-compatible tools
/// report it: `bun/1.4.5 npm/? node/v24.3.0 ...`.
pub fn running_package_manager() -> Option<&'static str> {
    let agent = std::env::var("npm_config_user_agent").ok()?;
    let name = agent.split('/').next()?;
    crate::cli::PACKAGE_MANAGERS
        .iter()
        .copied()
        .find(|known| *known == name)
}

/// `directory` as every shell reads one word: quoted when it holds a space
/// or another character a shell gives a meaning to.
fn quoted(directory: &str) -> String {
    let plain = directory
        .chars()
        .all(|c| c.is_alphanumeric() || matches!(c, '-' | '_' | '.' | '/' | '\\' | ':'));
    if plain {
        directory.to_owned()
    } else {
        format!("\"{directory}\"")
    }
}

/// The commands that install and run the new app, one per line so every
/// shell runs them, Windows PowerShell 5.1 too. iOS builds only on macOS.
fn next_steps(directory: &str, package_manager: &str, macos: bool) -> Vec<String> {
    let mut steps = vec![
        format!("cd {}", quoted(directory)),
        format!("{package_manager} install"),
    ];
    if macos {
        steps.push(format!("{package_manager} run ios"));
    }
    steps.push(format!("{package_manager} run android"));
    steps.push(format!("{package_manager} run web"));
    steps
}

pub fn run(invocation: &Invocation) -> Result<Outcome, Failure> {
    let target = Path::new(&invocation.positionals()[0]);
    let package_manager = match invocation.value("package-manager") {
        Some(named) => named,
        None => running_package_manager().unwrap_or("npm"),
    };

    // `.` and `./my-app/` name a directory by its full path.
    let directory = std::path::absolute(target)?;
    let basename = directory
        .file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_default();
    let name = app_name(&basename);
    if !config::is_name(&name) {
        return Err(Failure::usage(format!(
            "The app name comes from the directory name, and `{basename}` gives `{name}`. Use a directory name that starts with a letter."
        )));
    }
    if config::is_reserved_name(&name) {
        return Err(Failure::usage(format!(
            "The app name comes from the directory name, and `{name}` is the name of a framework the app uses. Use another directory name."
        )));
    }
    let occupied = fs::read_dir(&directory).is_ok_and(|mut entries| entries.next().is_some());
    if occupied && !invocation.switch("yes") {
        return Err(Failure::confirmation(format!(
            "{} is not empty. Pass `--yes` to write the app into it; files the template names are replaced.",
            directory.display()
        )));
    }

    let app = Config::new(&name);
    let runtime = template::runtime_version();
    let router = [ROUTER.to_owned()];
    let tokens = [
        ("__PACKAGE_NAME__", package_name(&basename)),
        (
            "__ROUTER_VERSION__",
            registry::versions(&runtime, &router).of(ROUTER, None),
        ),
        ("__CROSSTIVE_VERSION__", runtime),
    ];
    let mut files = template::render("app", "", &tokens);
    files.push(template::Rendered {
        path: config::FILE.to_owned(),
        bytes: app.to_json().into_bytes(),
        executable: false,
    });
    // A new app is on React Native, not react-native-tvos, so it has no tvOS.
    for platform in PLATFORMS.iter().filter(|platform| **platform != "tvos") {
        // A new app has no module installed yet.
        files.extend(native_project::render(&directory, &app, &[], platform)?);
    }
    files.sort_by(|a, b| a.path.cmp(&b.path));
    for file in &files {
        native_project::write(&directory, file)?;
    }

    let shown = target.display();
    let next_steps = next_steps(
        &shown.to_string(),
        package_manager,
        cfg!(target_os = "macos"),
    );
    let text = format!(
        "Created {name} in {shown} ({} files).\n\nNext:\n{}\nA new module or a change to crosstive.json reaches the app on its next build: run the same command again.\n",
        files.len(),
        next_steps
            .iter()
            .map(|step| format!("  {step}\n"))
            .collect::<String>()
    );
    let data = json!({
        "name": name,
        "directory": directory.to_string_lossy(),
        "files": files.iter().map(|file| file.path.as_str()).collect::<Vec<_>>(),
        "nextSteps": next_steps,
    });
    Ok(Outcome::new(data, text))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_the_app_after_its_directory() {
        assert_eq!(app_name("my-app"), "MyApp");
        assert_eq!(app_name("shop_2 mobile"), "Shop2Mobile");
        assert_eq!(app_name("Demo"), "Demo");
        assert_eq!(app_name("2048"), "2048");
        assert_eq!(package_name("My App"), "my-app");
        assert_eq!(package_name("demo_app"), "demo-app");
    }

    #[test]
    fn lists_ios_steps_only_on_macos_and_one_command_per_line() {
        assert_eq!(
            next_steps("my-app", "npm", true),
            [
                "cd my-app",
                "npm install",
                "npm run ios",
                "npm run android",
                "npm run web",
            ]
        );
        assert_eq!(next_steps("My App", "npm", true)[0], "cd \"My App\"");
        let elsewhere = next_steps("my-app", "npm", false);
        assert_eq!(
            elsewhere,
            ["cd my-app", "npm install", "npm run android", "npm run web"]
        );
        assert!(
            next_steps("my-app", "npm", true)
                .iter()
                .all(|step| !step.contains("&&"))
        );
    }
}
