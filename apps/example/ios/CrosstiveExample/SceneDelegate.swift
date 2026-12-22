import CrosstiveRuntime
import React
import React_RCTAppDelegate
import ReactAppDependencyProvider
import UIKit

class SceneDelegate: RCTDefaultReactNativeFactoryDelegate, UIWindowSceneDelegate {
  var window: UIWindow?
  var reactNativeFactory: RCTReactNativeFactory?

  func scene(
    _ scene: UIScene,
    willConnectTo session: UISceneSession,
    options connectionOptions: UIScene.ConnectionOptions
  ) {
    guard let windowScene = scene as? UIWindowScene else {
      return
    }

    dependencyProvider = RCTAppDependencyProvider()
    reactNativeFactory = RCTReactNativeFactory(delegate: self)
    window = UIWindow(windowScene: windowScene)
    
    #if DEBUG
    let devMenuConfiguration = RCTDevMenuConfiguration(
      devMenuEnabled: true,
      shakeGestureEnabled: true,
      keyboardShortcutsEnabled: true
    )
    reactNativeFactory?.devMenuConfiguration = devMenuConfiguration
    #endif
    
    reactNativeFactory?.startReactNative(
      withModuleName: "CrosstiveExample",
      in: window,
      connectionOptions: connectionOptions
    )
    showLaunchScreenUntilFirstRender()
    connectionOptions.urlContexts.forEach { _ = CrosstiveAppHooks.shared.open($0.url) }
  }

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
    let links = URLContexts.filter { !CrosstiveAppHooks.shared.open($0.url) }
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
  }

  override func bundleURL() -> URL? {
    #if DEBUG
    RCTBundleURLProvider.sharedSettings().jsBundleURL(forBundleRoot: "index")
    #else
    CrosstiveAppHooks.shared.bundleURL()
    #endif
  }
}
