import CrosstiveRuntime
import UIKit

/// The points where the app's own Swift runs. To use one, subclass this as
/// `AppHooks` in `native/ios/AppHooks.swift` and override it.
class CrosstiveAppHooks {
  static let shared: CrosstiveAppHooks = CrosstiveAppHooks()

  /// The app started, before React Native does.
  func didFinishLaunching(
    _ application: UIApplication,
    options: [UIApplication.LaunchOptionsKey: Any]?
  ) {}

  /// A URL opened the app. Return true when it is handled here: JavaScript's
  /// `Linking` then does not receive it, unless it is the URL that started the app.
  func open(_ url: URL) -> Bool { false }

  /// The JavaScript bundle of a release build: a downloaded update, or the one in the app.
  func bundleURL() -> URL? {
    MainActor.assumeIsolated { JavaScriptBundle.url }
  }
}
