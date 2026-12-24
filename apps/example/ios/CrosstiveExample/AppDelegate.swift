import CrosstiveRuntime
import React
import UIKit

@main
class AppDelegate: UIResponder, UIApplicationDelegate {
  func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    #if os(iOS)
      AppEvents.shared.start()
      AppEvents.shared.javaScriptStarter = { ReactNativeApp.shared.startWithoutScreen() }
    #endif
    JavaScriptBundle.reloader = { RCTTriggerReloadCommandListeners("The app asked for it") }
    AppIntentsSetup.start()
    cts_app_intents_launch()
    cts_background_location_launch()
    cts_background_tasks_launch()
    cts_calls_launch()
    cts_diagnostics_launch()
    cts_firebase_analytics_launch()
    cts_firebase_crashlytics_launch()
    cts_firebase_messaging_launch()
    cts_firebase_remote_config_launch()
    cts_host_launch()
    cts_image_picker_launch()
    cts_updates_launch()
    CrosstiveAppHooks.shared.didFinishLaunching(application, options: launchOptions)
    return true
  }

  #if os(iOS)
  // Modules receive the push token and remote notifications through `AppEvents`.

  func application(
    _ application: UIApplication,
    didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data
  ) {
    AppEvents.shared.didRegisterForRemoteNotifications(deviceToken: deviceToken)
  }

  func application(
    _ application: UIApplication,
    didFailToRegisterForRemoteNotificationsWithError error: Error
  ) {
    AppEvents.shared.didFailToRegisterForRemoteNotifications(error: error)
  }

  func application(
    _ application: UIApplication,
    didReceiveRemoteNotification userInfo: [AnyHashable: Any],
    fetchCompletionHandler completionHandler: @escaping (UIBackgroundFetchResult) -> Void
  ) {
    AppEvents.shared.didReceiveRemoteNotification(userInfo, completion: completionHandler)
  }

  // Modules limit the orientations through `AppEvents`; iOS 27 asks the scene delegate instead.
  func application(
    _ application: UIApplication,
    supportedInterfaceOrientationsFor window: UIWindow?
  ) -> UIInterfaceOrientationMask {
    AppEvents.shared.supportedInterfaceOrientations(for: window?.windowScene)
  }
  #endif
}
