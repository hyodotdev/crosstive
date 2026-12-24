---
title: How Crosstive works
description: The pieces of Crosstive, what each one does, and when it runs, from a command on your computer to a call on a phone.
---

React Native lets you write an app for iOS and Android in TypeScript. It does
not cover every phone feature: storing data, reading the battery, or picking a
photo needs extra native code. **Crosstive supplies that native code as npm
packages, called modules.** You install one and call it like any other
TypeScript library.

## What a running app is made of

![Your app sits on top. It draws screens through React Native directly, and asks Crosstive modules for phone features. The modules use the Crosstive runtime, which also sits on React Native. React Native runs on the device.](/diagrams/running-app.svg)

- **Your app** is the code you write.
- **A module** is one phone feature, such as [`@crosstive/kv`](/modules/kv) for
  storage or [`@crosstive/device`](/modules/device) for the phone's model and
  battery.
- **The runtime** is the `crosstive` package. It holds the code every module
  needs, such as turning a native failure into a JavaScript error. Modules
  use it; your own code rarely does.
- **React Native** still draws the screens and runs your JavaScript. Crosstive
  replaces no part of it.

## Three moments

Most of Crosstive never reaches a phone. It helps to ask _when_ each piece
works:

![Three steps. First, Crosstive contributors write a module: a contract in Rust goes through the generator and becomes an npm package. Second, you build an app: modules and crosstive.json go through the build and become the ios and android projects. Third, people use the app: your code calls a module, and the module calls the device.](/diagrams/three-moments.svg)

| Piece                                | What it does                                                                      | When it works                         |
| ------------------------------------ | --------------------------------------------------------------------------------- | ------------------------------------- |
| [Contract](/concepts/rust-as-source) | A short Rust file that lists a module's functions and types                       | When a module is written              |
| [Generator](/cli/generate)           | Reads the contract and writes the matching TypeScript, C++, Swift, and Kotlin     | When a module is written              |
| [The `crosstive` command](/cli)      | Creates an app, adds modules, and checks your setup                               | On your computer, when you type it    |
| [The build](/getting-started/build)  | Writes the native projects, `ios/`, `android/`, and `web/`, then compiles the app | On your computer, when you run it     |
| Modules and runtime                  | Carry your calls to the device                                                    | Inside the app, while someone uses it |

## Where Rust comes in

Rust is a programming language. Crosstive uses it for two separate jobs, and
neither asks you to know it:

1. **Every module's contract is written in Rust.** One file describes the
   module, and the generator writes it out for each language, so your TypeScript
   types always match the native code.
2. **Some modules also do their work in Rust.** Storage should behave the same
   on every phone, so `Kv` is written once in Rust. iOS and Android each have
   their own way to ask for the user's languages, so `Localization` is written
   in Swift for iOS and in Kotlin for Android.

A module that does its work in Rust, like `Kv`, is called _thick_. One like
`Localization` is called _thin_. Both look the same from your code;
[Thick and thin modules](/concepts/thick-and-thin-modules) compares them. Rust code arrives
[already compiled](/concepts/prebuilt-binaries), so you never install Rust.

## What happens when you build an app

Take an app that gets its first module:

```bash
npx crosstive add kv
npm install
npm run ios
```

1. **`crosstive add`** writes the module into `package.json`.
2. **`npm install`** downloads it: TypeScript, native code, and for `Kv` the
   compiled Rust.
3. **`npm run ios`** is [`crosstive run ios`](/cli/run), which does three
   things in order:
   - **It writes the iOS project.** It reads `crosstive.json`, which holds
     the app's name, icon, and permission texts, and what each module needs,
     and updates the project to match.
   - **React Native's SwiftPM setup** connects the module to the iOS project.
     Swift Package Manager does this through React Native's autolinking: it
     finds native code in your npm packages by itself. On Android, Gradle does
     it during the build.
   - **React Native's `run-ios`** builds and starts the app. Xcode compiles
     it, and Metro, React Native's bundler, packs your JavaScript.

Crosstive's part ends when the native project is up to date; React Native and
the platform's tools do the rest. You repeat only what a change needs:

| You changed                   | Do this                                                         |
| ----------------------------- | --------------------------------------------------------------- |
| TypeScript                    | Nothing; the running app reloads. On the web, run `npm run web` |
| `crosstive.json` or `native/` | `npm run ios` or `npm run android` again                        |
| The modules you use           | `npm install`, then `npm run ios` or `npm run android` again    |

## What happens when you call a module

```ts
import { Kv } from "@crosstive/kv";
import { Localization } from "@crosstive/localization";

Kv.set("theme", "dark");
Kv.get("theme"); // "dark"

Localization.locales(); // [{ tag: "ko-KR", language: "ko", region: "KR" }]
```

![Two calls side by side. Kv.get and Localization.locales both go from your code to generated C++, which checks and converts the values. Kv.get then runs Rust, which looks up the key in its store and returns the value or null. Localization.locales runs Swift or Kotlin, which asks iOS or Android and returns the user's languages.](/diagrams/two-calls.svg)

Follow `Kv.get("theme")`:

1. **JavaScript calls C++ directly.** React Native offers this through JSI, its
   link between JavaScript and native code. No message waits in a queue.
2. **The generated C++ checks the call.** A number where `get` takes a string
   throws a `TypeError` here.
3. **It calls the Rust function**, which looks up `theme` in the module's store.
4. **The answer comes back the same way**, and your next line runs.

`Localization.locales()` takes the same road and turns off at step 3: Swift asks
iOS, or Kotlin asks Android. A function that takes longer, such as a Face ID
prompt, returns a `Promise` and does not hold up the screen.

On the web there is no C++: Rust runs in the browser as WebAssembly, and a
platform feature is written in TypeScript.
[The JS boundary and threads](/concepts/js-boundary-and-threads) has the details
of both.

## Updating an app people already have

An installed app has two parts, and they are updated in different ways:

- **Native code**: the modules, the runtime, and `ios/` and `android/`. Only a
  new version from the App Store or Google Play can change it.
- **JavaScript and images**: your screens and logic. The app can download new
  ones itself, without a store release. This is called an over-the-air update.

The [`Updates`](/modules/updates) module does this. `npx crosstive updates export`
writes the new files and signs them, any web host serves them, and the app gets them
while people use it. There is no service to sign up for.

An update must fit the native code already on the phone. JavaScript that calls a
module the installed app lacks fails, so each update names the native code it was made
for, and other apps do not get it. An update that fails to start is taken back.

The [`InAppUpdates`](/modules/in-app-updates) module is something else: it installs a
new store version from Google Play.

## A real app

Petgu, an app for people raising pets together, was written with Expo and then
rebuilt on Crosstive. The rebuilt app is not in the stores yet. It is put
together like this:

| Part                              | Comes from                                                                                                                                                                  |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Screens and logic                 | The app's own TypeScript, kept from the Expo app                                                                                                                            |
| Phone features                    | 13 Crosstive modules, among them [`SecureStore`](/modules/secure-store), [`ImagePicker`](/modules/image-picker), and [`AppleAuthentication`](/modules/apple-authentication) |
| Navigation                        | React Navigation                                                                                                                                                            |
| Push messages, ads, crash reports | Other React Native libraries, which work beside Crosstive modules                                                                                                           |
| Native projects                   | Written by every build, from `crosstive.json` and 13 files in [`native/`](/getting-started/native-code)                                                                     |
| Over-the-air updates              | Hot Updater, not switched on yet                                                                                                                                            |
