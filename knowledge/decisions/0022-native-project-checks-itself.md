# 0022: A native project checks itself before it compiles

## Status

Accepted on 2026-12-19; Hyo approved the design the day it was built. It
follows from [ADR 0021](0021-build-is-one-step.md), which left this case
open, and from Hyo's request that no build depend on a person remembering a
step. It adds a build phase and a Gradle task to every generated project and
a file to the `crosstive` package.

## Context

`crosstive build` and `crosstive run` write the native project before they
compile. A build started in Xcode or Android Studio does not: after a change
to `crosstive.json`, `native/`, or the installed modules it compiled the old
project without an error, and the app ran with the old settings. The guides
told the developer to run `build --no-compile` first, which is the step to
remember that ADR 0021 set out to remove.

## Decision

1. **Every generated project checks itself first.** The Xcode project's
   first build phase and a Gradle task that `preBuild` depends on,
   `checkNativeProject`, run `bin/check-native-project.js` of the `crosstive`
   package before anything compiles.
2. **The check is `build <platform> --check`.** The script runs it with
   `--json` and reads the answer, so there is one definition of "out of
   date": the files a build would write differ from the ones on disk.
3. **A project that would change stops the build** with one line: what is
   out of date and the command that fixes it,
   `npx crosstive build <platform> --no-compile`.
4. **A check that cannot run is a warning, and the build goes on.** That
   covers a `crosstive.json` value read from a `${env.NAME}` the IDE does not
   have, and a `crosstive` package without its binary.
5. **`crosstive build` and `crosstive run` run the same check** through the
   tool they start. It passes, because they wrote the project a moment
   earlier.

## Evidence

- In an app created from packed tarballs, after `displayName` changed,
  `xcodebuild` on `ios/Starter.xcodeproj` failed with
  `error: ios/ is out of date: …` and `./gradlew :app:preBuild` failed in
  `:app:checkNativeProject` with the same line for `android/`. After
  `build android --no-compile` the Gradle task passed.
- With the project still out of date, `npm run ios` and `npm run android`
  wrote it, passed the check inside `xcodebuild` and Gradle, and started the
  app on an iPhone simulator and a Pixel 2 under its new name.
- React Native's SwiftPM setup and `pod install` left the new build phase as
  it was written: `build ios --check` reported no change after each.
- With the release binary the check took 0.5 s for `ios/` and 0.1 s for
  `android/` in `apps/example`, which has 16 modules.
- `packages/core/bin/check-native-project.test.mjs` covers the three
  answers: up to date, out of date, and cannot run.
- Not run: the check inside the Xcode and Android Studio windows, and on
  Windows.

## Consequences

- A developer never has to know when to run `build --no-compile`; the build
  that needs it says so.
- Every native build starts Node.js once more and takes the time of one
  `--check`.
- An app whose `crosstive.json` reads environment variables is not protected
  in an IDE that does not have them. It sees a warning instead.
- A `crosstive.json` that fails to load does not stop an IDE build either;
  the warning carries its error.
- The generated Xcode project sources React Native's
  `with-environment.sh` for the path of Node.js, as its bundling phase does.

## Alternatives

- **Compare modification times in a shell script.** It starts no tool. It
  needs a list of every input, including each file `crosstive.json` names,
  written in a second generated file, and a fresh clone or a branch switch
  reports changes that are not there.
- **Write the project from the build phase.** The IDE has already loaded the
  project it is building, so the change would reach the next build, not this
  one, and a build would edit files under the developer.
- **Fail when the check cannot run.** It protects an app that reads
  environment variables only by making its IDE builds impossible.
