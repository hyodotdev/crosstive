# Decisions

Architecture decision records. An ADR states why a design was chosen; the rule
that follows from it lives in `knowledge/internal/` and is updated in the same
change.

| ADR                                                             | Status   | Decision                                                                                             |
| --------------------------------------------------------------- | -------- | ---------------------------------------------------------------------------------------------------- |
| [0001](0001-spec-source-is-rust.md)                             | Accepted | Rust source is the module contract; every other language is generated                                |
| [0002](0002-thin-module-call-path.md)                           | Accepted | Thin modules call C++ → Swift / Kotlin with no Rust in the path                                      |
| [0003](0003-binding-backend.md)                                 | Accepted | Own generator that reuses proven designs, not an adopted tool                                        |
| [0004](0004-e2e-tool.md)                                        | Accepted | Maestro drives device end-to-end and conformance runs                                                |
| [0005](0005-minimum-platform-versions.md)                       | Accepted | Minimum iOS, Android, and toolchain versions follow React Native 0.88                                |
| [0006](0006-spec-and-implementation-split.md)                   | Accepted | A module's spec is its own declarations-only crate, approved before implementation                   |
| [0007](0007-module-c-abi-and-platform-plugins.md)               | Accepted | One generated C ABI per module is the seam; a platform is a registry row plus plugins                |
| [0008](0008-wire-format-below-the-c-abi.md)                     | Accepted | Below the C ABI, compound values cross in an internal binary format; JS never serializes             |
| [0009](0009-react-native-packaging.md)                          | Accepted | The generator writes the build files that let React Native autolinking install a module              |
| [0010](0010-conformance-suites-as-data.md)                      | Accepted | A module's behavior is one JSON suite that the Rust and the device runners both read                 |
| [0011](0011-runtime-and-cli-distribution.md)                    | Accepted | The npm `crosstive` package carries every runtime and launches a prebuilt CLI binary                 |
| [0012](0012-prebuild-owns-native-directories.md)                | Accepted | `prebuild` renders and owns `ios/` and `android/` from `crosstive.json`; no hook at `prebuild` time  |
| [0013](0013-docs-on-github-pages.md)                            | Accepted | The docs site deploys to GitHub Pages from the repository's only workflow                            |
| [0014](0014-native-settings-in-crosstive-json.md)               | Accepted | Icons, start screens, URL schemes, entitlements, files, and Gradle plugins are `crosstive.json` keys |
| [0015](0015-one-official-module-set.md)                         | Accepted | Every module lives in this repository and arrives by pull request; no third-party module ecosystem   |
| [0016](0016-one-release-version.md)                             | Accepted | The runtime, the CLI, and every module share one version; `crosstive add` installs modules at it     |
| [0017](0017-platforms-beyond-mobile-and-web.md)                 | Accepted | Every platform from one spec, starting with the web: Rust modules as WebAssembly, thin ones in TS    |
| [0018](0018-app-owned-native-folder.md)                         | Accepted | An app keeps its own native code and merged files in `native/`; `ios/` and `android/` stay generated |
| [0019](0019-swiftpm-and-one-run-command.md)                     | Accepted | iOS builds with SwiftPM from a generated `Package.swift`; `crosstive run` leaves no step to remember |
| [0020](0020-file-based-router.md)                               | Accepted | `@crosstive/router`: files under `app/` are the screens, on React Navigation                         |
| [0021](0021-build-is-one-step.md)                               | Accepted | No `prebuild`: `crosstive build` and `crosstive run` write the native project as their first step    |
| [0022](0022-native-project-checks-itself.md)                    | Accepted | A build started in Xcode or Android Studio stops on a native project that is out of date             |
| [0023](0023-release-workflow.md)                                | Accepted | A workflow started by hand publishes every npm package; npm trusts it instead of a token             |
| [0024](0024-typed-routes-and-rendered-pages.md)                 | Accepted | Paths are type-checked from the files; catch-all routes, a drawer, and pages rendered to HTML        |
| [0025](0025-missing-members-do-not-throw.md)                    | Accepted | A member the platform lacks returns `null` or stays silent instead of throwing; modules widened      |
| [0026](0026-modules-declare-sdk-needs.md)                       | Accepted | A module declares the Swift packages, URL schemes, and Android values its SDK needs                  |
| [0027](0027-app-events-reach-modules-through-the-runtime.md)    | Accepted | The runtime owns notification and push events of the app, and modules subscribe                      |
| [0028](0028-a-view-is-declared-in-the-spec.md)                  | Accepted | A spec declares views; one container hosts them and the module carries props, commands, and events   |
| [0029](0029-javascript-runs-without-a-screen.md)                | Accepted | A module can start the app's JavaScript in the background; lists in `Info.plist` add up              |
| [0030](0030-a-module-can-bring-an-app-extension.md)             | Accepted | A module can bring an iOS app extension, and a build adds its target                                 |
| [0031](0031-an-app-names-its-widgets.md)                        | Accepted | An app lists its widgets in `crosstive.json`, and what they show is data                             |
| [0032](0032-an-app-updates-its-javascript-from-its-own-host.md) | Accepted | An app takes signed updates of its JavaScript from its own web host                                  |
| [0033](0033-an-app-lists-its-intents.md)                        | Accepted | An app lists what Siri and Shortcuts can ask for in `crosstive.json`, and JavaScript answers         |
| [0034](0034-a-ui-package.md)                                    | Accepted | Components, themes, and compiled styles in one package, `@crosstive/ui`; a package can bring fonts   |
| [0035](0035-a-package-is-released-alone.md)                     | Accepted | A module or a library can be released alone, for the one runtime it names                            |
| [0036](0036-one-word-for-one-meaning.md)                        | Accepted | One list of words for permissions, errors, time, and sizes in every module, checked by an audit      |

## Format

Each file is `NNNN-short-title.md` with these sections: Status, Context,
Decision, Evidence, Consequences, Alternatives. `Proposed` means Hyo has not
approved it; only `Accepted` ADRs bind later work. A superseded ADR stays in
place and links to its replacement.
