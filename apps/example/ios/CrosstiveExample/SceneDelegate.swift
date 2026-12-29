import CrosstiveRuntime
import React
import React_RCTAppDelegate
import ReactAppDependencyProvider
import UIKit

class SceneDelegate: UIResponder, UIWindowSceneDelegate {
  var window: UIWindow?

  func scene(
    _ scene: UIScene,
    willConnectTo session: UISceneSession,
    options connectionOptions: UIScene.ConnectionOptions
  ) {
    guard let windowScene = scene as? UIWindowScene else {
      return
    }

    window = UIWindow(windowScene: windowScene)
    ReactNativeApp.shared.start(in: window, connectionOptions: connectionOptions)
    showLaunchScreenUntilFirstRender()
    for context in connectionOptions.urlContexts where !context.url.isFromExtension {
      _ = CrosstiveAppHooks.shared.open(context.url)
    }
    #if os(iOS)
    if let action = connectionOptions.shortcutItem { AppEvents.shared.didChooseQuickAction(action) }
    for activity in connectionOptions.userActivities { AppEvents.shared.didContinue(activity) }
    #endif
  }

  #if os(iOS)
  func windowScene(
    _ windowScene: UIWindowScene,
    performActionFor shortcutItem: UIApplicationShortcutItem,
    completionHandler: @escaping (Bool) -> Void
  ) {
    AppEvents.shared.didChooseQuickAction(shortcutItem)
    completionHandler(true)
  }
  #endif

  /// Keeps the launch screen up until JavaScript draws, with no blank screen between them.
  private func showLaunchScreenUntilFirstRender() {
    let launchScreen = UIStoryboard(name: "LaunchScreen", bundle: nil).instantiateInitialViewController()
    guard let root = window?.rootViewController?.view as? RCTSurfaceHostingProxyRootView,
      let picture = launchScreen?.view
    else { return }
    picture.frame = root.bounds
    picture.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    root.loadingViewFadeDelay = 0
    root.loadingViewFadeDuration = 0
    root.loadingView = picture
  }

  func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
    let links = URLContexts.filter {
      !$0.url.isFromExtension && !CrosstiveAppHooks.shared.open($0.url)
    }
    if !links.isEmpty { RCTLinkingManager.scene(scene, openURLContexts: links) }
  }

  // Xcode 26 does not know this method of iOS 27.
  #if os(iOS) && compiler(>=6.4)
  // Modules limit the orientations through `AppEvents`.
  @available(iOS 27.0, *)
  func supportedInterfaceOrientations(for windowScene: UIWindowScene) -> UIInterfaceOrientationMask {
    AppEvents.shared.supportedInterfaceOrientations(for: windowScene)
  }
  #endif

  func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
    RCTLinkingManager.scene(scene, continue: userActivity)
    #if os(iOS)
    AppEvents.shared.didContinue(userActivity)
    #endif
  }
}

extension URL {
  /// Whether an extension of the app opened it, which a module handles and JavaScript does not see.
  fileprivate var isFromExtension: Bool {
    let own = Bundle.main.object(forInfoDictionaryKey: "CrosstiveAppScheme") as? String
    return own != nil && scheme?.lowercased() == own?.lowercased()
  }
}

/// The app's one React Native, started by its first scene, or without one for
/// work in the background.
final class ReactNativeApp: RCTDefaultReactNativeFactoryDelegate {
  static let shared = ReactNativeApp()

  private lazy var factory = makeFactory()
  private let launchLink = LaunchLink()

  func start(in window: UIWindow?, connectionOptions: UIScene.ConnectionOptions) {
    launchLink.read(connectionOptions)
    startWithoutScreen()
    factory.startReactNative(withModuleName: "CrosstiveExample", in: window)
  }

  /// Runs `index.js`, which renders nothing until a scene connects. Does nothing when it ran.
  func startWithoutScreen() {
    // Called without Swift's bridging, which copies a dictionary and takes no `nil`.
    let start = #selector(
      RCTRootViewFactory.initializeReactHost(launchOptions:bundleConfiguration:devMenuConfiguration:))
    typealias Start = @convention(c) (
      RCTRootViewFactory, Selector, NSDictionary, RCTBundleConfiguration, RCTDevMenuConfiguration?
    ) -> Void
    unsafeBitCast(factory.rootViewFactory.method(for: start), to: Start.self)(
      factory.rootViewFactory, start, launchLink, factory.bundleConfiguration,
      factory.devMenuConfiguration)
  }

  private func makeFactory() -> RCTReactNativeFactory {
    dependencyProvider = RCTAppDependencyProvider()
    let factory = RCTReactNativeFactory(delegate: self)
    #if DEBUG
    factory.devMenuConfiguration = RCTDevMenuConfiguration(
      devMenuEnabled: true,
      shakeGestureEnabled: true,
      keyboardShortcutsEnabled: true
    )
    #endif
    return factory
  }

  override func bundleURL() -> URL? {
    #if DEBUG
    RCTBundleURLProvider.sharedSettings().jsBundleURL(forBundleRoot: "index")
    #else
    CrosstiveAppHooks.shared.bundleURL()
    #endif
  }
}

/// The options React Native starts with. It looks into them whenever JavaScript asks for the link
/// that opened the app, so a scene that connects after JavaScript started still adds its own.
private final class LaunchLink: NSDictionary, @unchecked Sendable {
  private var options: NSDictionary = [:]

  func read(_ connection: UIScene.ConnectionOptions) {
    if let link = connection.urlContexts.first(where: { !$0.url.isFromExtension }) {
      options = [UIApplication.LaunchOptionsKey.url: link.url]
    } else if let activity = connection.userActivities.first {
      options = [
        UIApplication.LaunchOptionsKey.userActivityDictionary: [
          UIApplication.LaunchOptionsKey.userActivityType.rawValue: activity.activityType,
          "UIApplicationLaunchOptionsUserActivityKey": activity,
        ]
      ]
    } else {
      options = [:]
    }
  }

  override var count: Int { options.count }
  override func object(forKey key: Any) -> Any? { options.object(forKey: key) }
  override func keyEnumerator() -> NSEnumerator { options.keyEnumerator() }
  override func copy(with zone: NSZone? = nil) -> Any { self }
}
