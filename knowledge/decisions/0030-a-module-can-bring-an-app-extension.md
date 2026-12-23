# 0030: A module can bring an iOS app extension

## Status

Proposed. Hyo reviews it with the pull request that adds the first module that
needs it, `@crosstive/share-receiver`.

## Context

Some features of iOS run outside the app, in a program of their own that ships
inside it: an app extension. The share sheet, widgets, Live Activities, and
pictures in push notifications all work this way. An extension is a separate
Xcode target with its own bundle ID, `Info.plist`, and entitlements, and it
exchanges files with the app through an app group.

A build owns the Xcode project ([0012](0012-prebuild-owns-native-directories.md)),
so a target an app adds by hand is gone after the next build. Without support in
the build, no module can offer these features.

Android has no such thing: its manifest and the module's own code are enough.

## Decision

1. **A module names its extension in `crosstive-module.json`.**

   ```json
   {
     "status": "implemented",
     "ios": {
       "extension": {
         "name": "Share",
         "sources": ["ios-extension/ShareViewController.swift"],
         "infoPlist": {
           "NSExtension": {
             "NSExtensionPointIdentifier": "com.apple.share-services",
             "NSExtensionPrincipalClass": "ShareViewController"
           }
         }
       }
     }
   }
   ```

   `sources` are Swift files of the module. The extension holds nothing else: no
   React Native, no JavaScript, and none of the app's own code.

2. **The build makes the target.** For the app `Shop` with the bundle ID
   `com.example.shop`, the target is `ShopShare` with the bundle ID
   `com.example.shop.share`. It has the app's name, version, build number,
   and team. The app developer writes nothing.

3. **The app and its extensions share one app group**, `group.` and the bundle ID.
   The build adds it to the entitlements of each, beside the groups the app
   lists itself, and writes its name as `CrosstiveAppGroup` in each `Info.plist`,
   where the module's Swift reads it. An app without an extension gets no group.

4. **An extension opens the app with a URL scheme of its own**, `crosstive.` and
   the bundle ID, in `Info.plist` as `CrosstiveAppScheme`. The app template
   keeps these URLs from JavaScript's `Linking`, so no router tries to open one.

5. **What an app may choose is a key of `crosstive.json`**, and the module's page
   documents it. The first is `shareReceiver`:

   ```json
   { "shareReceiver": { "types": ["image", "link"], "maxFiles": 5 } }
   ```

   One key sets both platforms: when iOS shows the app in the share sheet, and the
   intent filters of the Android manifest.

## Consequences

- To sign for a device, Apple's portal needs an ID for the extension and the app
  group. Xcode's automatic signing makes both. A team that signs by hand makes
  them, and a provisioning profile for each extension.
- An extension adds a few hundred kilobytes to the app.
- An app that keeps its native projects by hand adds the target itself.

## Alternatives

- **The app writes the extension in `native/`.** It keeps the module simple, but
  every app would repeat the same Swift, and the target would still need the build.
- **Only `CFBundleDocumentTypes`**, which lists an app in the share sheet for files
  without an extension. It takes no links and no text, which is most of what
  people share.
