//! `crosstive updates`: new JavaScript for installed apps, as signed files for
//! any web host. The Updates module gets them.

use std::collections::BTreeMap;
use std::fs;
use std::io::{self, ErrorKind, Write};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use base64ct::{Base64, Encoding};
use p256::ecdsa::signature::Signer;
use p256::ecdsa::{Signature, SigningKey};
use p256::pkcs8::{DecodePrivateKey, EncodePrivateKey, EncodePublicKey, LineEnding};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};

use crate::cli::{Invocation, UPDATE_PLATFORMS};
use crate::commands::build::{platform, react_native_cli, step};
use crate::config::{Config, Updates};
use crate::output::{Failure, Outcome};
use crate::project;
use crate::runtime_id;

/// The private key, in the app. It never goes to the host or into Git.
const KEY_FILE: &str = "crosstive-updates.key";
/// The private key's text, for a build server.
const KEY_VARIABLE: &str = "CROSSTIVE_UPDATES_KEY";
const OUTPUT: &str = "build/updates";
const SOURCE_MAPS: &str = "build/updates-source-maps";

/// `updates key`: makes the app's key once, and shows its public half.
pub fn key(invocation: &Invocation) -> Result<Outcome, Failure> {
    let root = invocation.root();
    let path = root.join(KEY_FILE);
    let (key, created) = match fs::read_to_string(&path) {
        Ok(text) => (read_key(&text, KEY_FILE)?, false),
        Err(error) if error.kind() == ErrorKind::NotFound => {
            ignore_key(&root)?;
            (write_key(&path)?, true)
        }
        Err(error) => return Err(Failure::io(&path, &error)),
    };
    let public = public_key(&key);
    let setting =
        json!({ "updates": { "url": "https://updates.example.com", "publicKey": public } });
    let setting = serde_json::to_string_pretty(&setting).expect("the setting serializes");
    let made = match created {
        true => format!(
            "Wrote {KEY_FILE}, the private key, and listed it in .gitignore. Keep a copy: without it, installed apps take no more updates.\n"
        ),
        false => format!("{KEY_FILE} exists already.\n"),
    };
    let text = format!(
        "{made}\nPut the public key in crosstive.json, with the address of your host:\n\n{setting}\n"
    );
    Ok(Outcome::new(
        json!({ "path": KEY_FILE, "created": created, "publicKey": public }),
        text,
    ))
}

fn write_key(path: &Path) -> Result<SigningKey, Failure> {
    let io = |error: io::Error| Failure::io(path, &error);
    let mut seed = [0; 32];
    let key = loop {
        getrandom::fill(&mut seed).map_err(|error| {
            Failure::new(
                "IO_ERROR",
                format!("The system gave no random bytes: {error}."),
            )
        })?;
        // One in 2^32 seeds is not a key of the curve.
        if let Ok(key) = SigningKey::from_slice(&seed) {
            break key;
        }
    };
    let pem = key.to_pkcs8_pem(LineEnding::LF).expect("a key encodes");
    let mut options = fs::OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
    let mut file = options.open(path).map_err(io)?;
    file.write_all(pem.as_bytes()).map_err(io)?;
    Ok(key)
}

/// Lists the private key in the app's `.gitignore` before it exists.
fn ignore_key(root: &Path) -> Result<(), Failure> {
    let path = root.join(".gitignore");
    let mut text = match fs::read_to_string(&path) {
        Ok(text) => text,
        Err(error) if error.kind() == ErrorKind::NotFound => String::new(),
        Err(error) => return Err(Failure::io(&path, &error)),
    };
    if text.lines().any(|line| line.trim() == KEY_FILE) {
        return Ok(());
    }
    if !text.is_empty() && !text.ends_with('\n') {
        text.push('\n');
    }
    text.push_str(KEY_FILE);
    text.push('\n');
    fs::write(&path, text).map_err(|error| Failure::io(&path, &error))
}

fn read_key(pem: &str, place: &str) -> Result<SigningKey, Failure> {
    SigningKey::from_pkcs8_pem(pem.trim()).map_err(|_| {
        Failure::new(
            "UPDATES_KEY",
            format!(
                "{place} does not hold the private key that `npx crosstive updates key` writes."
            ),
        )
    })
}

fn public_key(key: &SigningKey) -> String {
    let der = key
        .verifying_key()
        .to_public_key_der()
        .expect("a key encodes");
    Base64::encode_string(der.as_bytes())
}

/// The key updates are signed with, checked against the one in the app.
fn signing_key(root: &Path, settings: &Updates) -> Result<SigningKey, Failure> {
    let key = match std::env::var(KEY_VARIABLE)
        .ok()
        .filter(|text| !text.is_empty())
    {
        Some(text) => read_key(&text, KEY_VARIABLE)?,
        None => {
            let path = root.join(KEY_FILE);
            match fs::read_to_string(&path) {
                Ok(text) => read_key(&text, KEY_FILE)?,
                Err(error) if error.kind() == ErrorKind::NotFound => {
                    return Err(Failure::new(
                        "UPDATES_KEY",
                        format!(
                            "{KEY_FILE} is not here. Copy it into the app, or put its text in the variable {KEY_VARIABLE}."
                        ),
                    ));
                }
                Err(error) => return Err(Failure::io(&path, &error)),
            }
        }
    };
    if public_key(&key) != settings.public_key {
        return Err(Failure::new(
            "UPDATES_KEY",
            "The private key does not belong to `updates.publicKey` in crosstive.json, so no installed app would take the update.",
        ));
    }
    Ok(key)
}

/// `updates runtime`: what an update made now would run on.
pub fn runtime(invocation: &Invocation) -> Result<Outcome, Failure> {
    let root = invocation.root();
    let (platform, _) = platform(
        &root,
        "updates runtime",
        UPDATE_PLATFORMS,
        invocation.positionals(),
    )?;
    let config = Config::load(&root)?;
    let modules = project::installed_modules(&root)?;
    let runtime = runtime_id::of(&root, &config, &modules, platform)?;
    let data = json!({ "platform": platform, "runtime": runtime.id, "parts": runtime.parts });
    Ok(Outcome::new(data, format!("{}\n", runtime.id)))
}

/// `updates export`: writes an update for each platform into one directory.
pub fn export(invocation: &Invocation) -> Result<Outcome, Failure> {
    let root = invocation.root();
    let json = invocation.switch("json");
    let built_in = invocation.switch("built-in");
    let message = invocation.value("message");
    let config = Config::load(&root)?;
    let Some(settings) = &config.updates else {
        return Err(Failure::new(
            "CONFIG_INVALID",
            "`updates` is not in crosstive.json. `npx crosstive updates key` shows what to add.",
        ));
    };
    let channel = invocation.value("channel").unwrap_or(settings.channel());
    if !Updates::is_channel(channel) {
        return Err(Failure::usage(format!(
            "`--channel` must hold only letters, digits, `-`, and `_`. Got `{channel}`."
        )));
    }
    let key = signing_key(&root, settings)?;
    let modules = project::installed_modules(&root)?;
    let mut platforms = Vec::new();
    for name in invocation.positionals() {
        let words = std::slice::from_ref(name);
        platforms.push(platform(&root, "updates export", UPDATE_PLATFORMS, words)?.0);
    }
    let runtimes = platforms
        .iter()
        .map(|platform| Ok(runtime_id::of(&root, &config, &modules, platform)?.id))
        .collect::<Result<Vec<String>, Failure>>()?;
    if let Some(expected) = invocation.value("runtime") {
        let differs = runtimes.iter().position(|runtime| runtime != expected);
        if let Some(index) = differs {
            return Err(Failure::new(
                "UPDATES_RUNTIME",
                format!(
                    "The app's native code for {} is now {}, not {expected}. Release it in the store first.",
                    platforms[index], runtimes[index]
                ),
            ));
        }
    }

    let output = root.join(invocation.value("output").unwrap_or(OUTPUT));
    let mut exported = Vec::new();
    for (platform, runtime) in platforms.iter().zip(&runtimes) {
        let mut files = Vec::new();
        let mut bundle = Value::Null;
        let work = root
            .join(OUTPUT)
            .with_file_name("updates-work")
            .join(platform);
        if !built_in {
            bundle = json!(compile(&root, platform, &work, json)?);
            store(
                &work.join("out"),
                &work.join("out"),
                &output.join("files"),
                &mut files,
            )?;
        }
        let created = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("a clock after 1970")
            .as_millis() as u64;
        let mut update = json!({
            "created": created,
            "platform": platform,
            "runtime": runtime,
            "channel": channel,
            "version": config.version(),
            "build": match *platform {
                "android" => config.android_version_code().to_string(),
                _ => config.ios_build_number().to_owned(),
            },
            "message": message,
            "bundle": bundle,
            "files": files,
        });
        let id = hex(&Sha256::digest(update.to_string()))[..16].to_owned();
        update["id"] = json!(id);
        let update = update.to_string();
        let signature: Signature = key.sign(update.as_bytes());
        let signature = Base64::encode_string(signature.to_der().as_bytes());
        let place = output
            .join(channel)
            .join(format!("{platform}-{runtime}.json"));
        let envelope = json!({ "update": update, "signature": signature });
        write(&place, envelope.to_string().as_bytes())?;
        let source_map = work.join("index.map");
        if source_map.exists() {
            let bytes = fs::read(&source_map).map_err(|error| Failure::io(&source_map, &error))?;
            write(
                &root.join(SOURCE_MAPS).join(format!("{platform}-{id}.map")),
                &bytes,
            )?;
        }
        if work.exists() {
            fs::remove_dir_all(&work).map_err(|error| Failure::io(&work, &error))?;
        }
        let size: u64 = files.iter().filter_map(|file| file["size"].as_u64()).sum();
        exported.push(json!({
            "platform": platform,
            "id": id,
            "runtime": runtime,
            "files": files.len(),
            "sizeBytes": size,
        }));
    }

    let mut text = String::new();
    for update in &exported {
        text.push_str(&format!(
            "{}: update {} for runtime {}, {} files, {:.1} MB\n",
            update["platform"].as_str().unwrap_or_default(),
            update["id"].as_str().unwrap_or_default(),
            update["runtime"].as_str().unwrap_or_default(),
            update["files"],
            update["sizeBytes"].as_f64().unwrap_or_default() / 1e6,
        ));
    }
    let shown = invocation.value("output").unwrap_or(OUTPUT);
    text.push_str(&format!(
        "Upload everything in {shown}/ to {}, the folder files/ first.\n",
        settings.url
    ));
    let data = json!({ "output": shown, "channel": channel, "updates": exported });
    Ok(Outcome::new(data, text))
}

/// Bundles the app for `platform` as its release build does, into `out/` of
/// `work`. Returns the name of the JavaScript there.
fn compile(root: &Path, platform: &str, work: &Path, json: bool) -> Result<&'static str, Failure> {
    let cli = react_native_cli(root)?;
    let react_native = Path::new(&cli)
        .parent()
        .expect("the CLI is in a package")
        .to_owned();
    let out = work.join("out");
    let io = |error: io::Error| Failure::io(work, &error);
    if work.exists() {
        fs::remove_dir_all(work).map_err(io)?;
    }
    fs::create_dir_all(&out).map_err(io)?;
    let work = work.canonicalize().map_err(io)?;
    let path = |name: &str| work.join(name).to_string_lossy().into_owned();
    // Xcode bundles the Apple TV app as `ios` too.
    let (bundler_platform, name) = match platform {
        "android" => ("android", "index.android.bundle"),
        _ => ("ios", "main.jsbundle"),
    };
    let (script, packager_map) = (path("index.js"), path("index.packager.map"));
    let (hermes_map, map) = (path("out/index.map"), path("index.map"));
    let bundle = path(&format!("out/{name}"));
    let mut tool = vec![cli.as_str(), "bundle", "--platform", bundler_platform];
    // Hermes compiles it, so there is nothing to minify.
    tool.extend(["--dev", "false", "--minify", "false", "--reset-cache"]);
    tool.extend(["--entry-file", "index.js", "--bundle-output", &script]);
    let assets = path("out");
    tool.extend([
        "--assets-dest",
        &assets,
        "--sourcemap-output",
        &packager_map,
    ]);
    step(json, root, "node", &tool)?;

    let hermes = hermes_compiler(&react_native)?;
    let arguments = [
        "-emit-binary",
        "-max-diagnostic-width=80",
        // It warns of each global, such as `setTimeout`.
        "-w",
        "-O",
        "-output-source-map",
    ];
    let mut tool = arguments.to_vec();
    tool.extend(["-out", &bundle, &script]);
    step(json, root, &hermes.to_string_lossy(), &tool)?;
    fs::rename(format!("{bundle}.map"), &hermes_map).map_err(io)?;
    let compose = react_native.join("scripts/compose-source-maps.js");
    let compose = compose.to_string_lossy();
    step(
        json,
        root,
        "node",
        &[&compose, &packager_map, &hermes_map, "-o", &map],
    )?;
    fs::remove_file(&hermes_map).map_err(io)?;
    Ok(name)
}

/// The compiler whose bytecode the app's Hermes reads: the one React Native depends on.
fn hermes_compiler(react_native: &Path) -> Result<PathBuf, Failure> {
    let program = match std::env::consts::OS {
        "macos" => "hermesc/osx-bin/hermesc",
        "windows" => "hermesc/win64-bin/hermesc.exe",
        _ => "hermesc/linux64-bin/hermesc",
    };
    project::resolve(react_native, "hermes-compiler")
        .map(|package| package.join(program))
        .filter(|path| path.is_file())
        .ok_or_else(|| {
            Failure::new(
                "DEPENDENCIES_NOT_INSTALLED",
                "`hermes-compiler`, which React Native depends on, is not in node_modules. Install dependencies first.",
            )
        })
}

/// Copies every file under `directory` to `files`, each named by its SHA-256, and lists it.
fn store(
    top: &Path,
    directory: &Path,
    files: &Path,
    listed: &mut Vec<Value>,
) -> Result<(), Failure> {
    let io = |error: io::Error| Failure::io(directory, &error);
    let entries = fs::read_dir(directory).map_err(io)?;
    let mut paths = BTreeMap::new();
    for entry in entries {
        let entry = entry.map_err(io)?;
        paths.insert(entry.path(), entry.file_type().map_err(io)?.is_dir());
    }
    for (path, is_directory) in paths {
        if is_directory {
            store(top, &path, files, listed)?;
            continue;
        }
        let bytes = fs::read(&path).map_err(io)?;
        let sha256 = hex(&Sha256::digest(&bytes));
        let relative = path.strip_prefix(top).expect("under the top");
        let parts: Vec<_> = relative.iter().map(|part| part.to_string_lossy()).collect();
        write(&files.join(&sha256), &bytes)?;
        listed.push(json!({ "path": parts.join("/"), "sha256": sha256, "size": bytes.len() }));
    }
    Ok(())
}

fn write(path: &Path, bytes: &[u8]) -> Result<(), Failure> {
    let io = |error: io::Error| Failure::io(path, &error);
    fs::create_dir_all(path.parent().expect("a file in a directory")).map_err(io)?;
    fs::write(path, bytes).map_err(io)
}

pub fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|byte| format!("{byte:02x}")).collect()
}
