#if os(iOS)
    import UIKit
    import UserNotifications

    /// The events iOS hands only to the app: notifications, and the device's
    /// push token. The app template forwards them here and modules subscribe,
    /// so no module sets a system delegate. Use it on the main thread.
    public final class AppEvents: NSObject {
        public static let shared = AppEvents()

        /// Ends a subscription. Dropping it keeps the subscription.
        public final class Subscription {
            private var end: (() -> Void)?

            fileprivate init(_ end: @escaping () -> Void) { self.end = end }

            public func cancel() {
                end?()
                end = nil
            }
        }

        private var nextKey = 0
        private var arrivals: [Int: (UNNotification) -> UNNotificationPresentationOptions?] = [:]
        private var taps: [Int: (UNNotificationResponse) -> Void] = [:]
        private var tokens: [Int: (Result<Data, Error>) -> Void] = [:]
        private var pushes: [Int: ([AnyHashable: Any]) async -> UIBackgroundFetchResult] = [:]
        /// The newest taps, for a subscriber that comes after them.
        private var keptTaps: [UNNotificationResponse] = []
        /// How many taps a later subscriber still receives.
        private static let keptTapLimit = 8
        private var token: Result<Data, Error>?

        // MARK: - JavaScript without a screen

        /// Starts JavaScript unless it runs. The app template sets it.
        public var javaScriptStarter: (() -> Void)?

        /// Starts JavaScript for work iOS hands the app in the background, when
        /// no screen did. It returns at once, so keep what JavaScript must get
        /// until it listens.
        public func startJavaScript() { javaScriptStarter?() }

        // MARK: - Interface orientations

        /// The orientations a module limits the app to, or `nil` for what
        /// `Info.plist` allows. Change it, then ask the view controllers to
        /// update their supported orientations.
        public var interfaceOrientationLimit: UIInterfaceOrientationMask?

        /// What `Info.plist` allows on this device; `Bundle` picks the `~ipad` list on an iPad.
        public private(set) lazy var declaredInterfaceOrientations: UIInterfaceOrientationMask = {
            let names =
                Bundle.main.object(forInfoDictionaryKey: "UISupportedInterfaceOrientations")
                as? [String] ?? []
            let masks: [String: UIInterfaceOrientationMask] = [
                "UIInterfaceOrientationPortrait": .portrait,
                "UIInterfaceOrientationPortraitUpsideDown": .portraitUpsideDown,
                "UIInterfaceOrientationLandscapeLeft": .landscapeLeft,
                "UIInterfaceOrientationLandscapeRight": .landscapeRight,
            ]
            let mask = names.reduce(into: UIInterfaceOrientationMask()) {
                $0.formUnion(masks[$1] ?? [])
            }
            return mask.isEmpty ? .all : mask
        }()

        /// What the app template's delegates return as the orientations of `scene`.
        @MainActor public func supportedInterfaceOrientations(for scene: UIWindowScene?)
            -> UIInterfaceOrientationMask
        {
            guard let limit = interfaceOrientationLimit else {
                return declaredInterfaceOrientations
            }
            var shown = scene?.keyWindow?.rootViewController
            while let presented = shown?.presentedViewController { shown = presented }
            // A screen that allows none of the limit would stop the app, so the limit gives way to it.
            let allowed = shown?.supportedInterfaceOrientations ?? .all
            return limit.isDisjoint(with: allowed) ? declaredInterfaceOrientations : limit
        }

        private func subscription(_ add: (Int) -> Void, _ remove: @escaping (Int) -> Void)
            -> Subscription
        {
            nextKey += 1
            let key = nextKey
            add(key)
            return Subscription { remove(key) }
        }

        /// A notification arrived while the app is in front. Return how to show
        /// it, or `nil` to leave the choice to the other subscribers.
        public func onNotification(
            _ handler: @escaping (UNNotification) -> UNNotificationPresentationOptions?
        ) -> Subscription {
            subscription({ arrivals[$0] = handler }, { [weak self] in self?.arrivals[$0] = nil })
        }

        /// The user tapped a notification or one of its actions, each reported
        /// once. A new subscriber first receives the newest taps from before
        /// it subscribed, such as the one that started the app.
        public func onResponse(_ handler: @escaping (UNNotificationResponse) -> Void)
            -> Subscription
        {
            for tap in keptTaps { handler(tap) }
            return subscription({ taps[$0] = handler }, { [weak self] in self?.taps[$0] = nil })
        }

        /// The device's push token, or why iOS gave none. A subscriber receives
        /// the newest answer at once when there is one.
        public func onDeviceToken(_ handler: @escaping (Result<Data, Error>) -> Void)
            -> Subscription
        {
            if let token { handler(token) }
            return subscription({ tokens[$0] = handler }, { [weak self] in self?.tokens[$0] = nil })
        }

        /// Whether iOS gave no push token because the app was signed without the
        /// push entitlement, which Apple gives the code 3000.
        public static func isWithoutPushEntitlement(_ error: any Error) -> Bool {
            let error = error as NSError
            return error.domain == NSCocoaErrorDomain && error.code == 3000
        }

        /// A remote notification arrived, also in the background. Return whether
        /// it brought new data.
        public func onRemoteNotification(
            _ handler: @escaping ([AnyHashable: Any]) async -> UIBackgroundFetchResult
        ) -> Subscription {
            subscription({ pushes[$0] = handler }, { [weak self] in self?.pushes[$0] = nil })
        }

        // MARK: - Quick actions

        private var quickActions: [Int: (UIApplicationShortcutItem) -> Void] = [:]
        private var keptQuickAction: UIApplicationShortcutItem?

        /// The user chose an action on the app's icon. The first subscriber
        /// also receives the one that started the app.
        public func onQuickAction(_ handler: @escaping (UIApplicationShortcutItem) -> Void)
            -> Subscription
        {
            if let keptQuickAction { handler(keptQuickAction) }
            keptQuickAction = nil
            return subscription(
                { quickActions[$0] = handler }, { [weak self] in self?.quickActions[$0] = nil })
        }

        /// Call from the scene delegate, when it connects and for each later action.
        public func didChooseQuickAction(_ item: UIApplicationShortcutItem) {
            if quickActions.isEmpty { keptQuickAction = item }
            for handler in quickActions.values { handler(item) }
        }

        // MARK: - User activities

        private var activityHandlers: [Int: (NSUserActivity) -> Void] = [:]
        private var keptActivity: NSUserActivity?

        /// The user went on in the app with something from outside of it, such
        /// as a search result. The first subscriber also receives the one that
        /// started the app.
        public func onUserActivity(_ handler: @escaping (NSUserActivity) -> Void) -> Subscription {
            if let keptActivity { handler(keptActivity) }
            keptActivity = nil
            return subscription(
                { activityHandlers[$0] = handler },
                { [weak self] in self?.activityHandlers[$0] = nil })
        }

        /// Call from the scene delegate, when it connects and for each later activity.
        public func didContinue(_ activity: NSUserActivity) {
            if activityHandlers.isEmpty { keptActivity = activity }
            for handler in activityHandlers.values { handler(activity) }
        }

        // MARK: - What the app template calls

        /// Call from `application(_:didFinishLaunchingWithOptions:)`.
        public func start() {
            UNUserNotificationCenter.current().delegate = self
        }

        public func didRegisterForRemoteNotifications(deviceToken: Data) {
            report(.success(deviceToken))
        }

        public func didFailToRegisterForRemoteNotifications(error: Error) {
            report(.failure(error))
        }

        private func report(_ answer: Result<Data, Error>) {
            token = answer
            for handler in tokens.values { handler(answer) }
        }

        public func didReceiveRemoteNotification(
            _ userInfo: [AnyHashable: Any],
            completion: @escaping (UIBackgroundFetchResult) -> Void
        ) {
            let handlers = Array(pushes.values)
            Task { @MainActor in
                var result = UIBackgroundFetchResult.noData
                for handler in handlers where await handler(userInfo) == .newData {
                    result = .newData
                }
                completion(result)
            }
        }
    }

    extension AppEvents: UNUserNotificationCenterDelegate {
        public func userNotificationCenter(
            _ center: UNUserNotificationCenter,
            willPresent notification: UNNotification,
            withCompletionHandler completionHandler:
                @escaping (UNNotificationPresentationOptions) -> Void
        ) {
            DispatchQueue.main.async {
                let answers = self.arrivals.values.compactMap { $0(notification) }
                // Nobody decided, so iOS shows it the way it does in the background.
                completionHandler(
                    answers.isEmpty
                        ? [.banner, .list, .sound] : answers.reduce([]) { $0.union($1) })
            }
        }

        public func userNotificationCenter(
            _ center: UNUserNotificationCenter,
            didReceive response: UNNotificationResponse,
            withCompletionHandler completionHandler: @escaping () -> Void
        ) {
            DispatchQueue.main.async {
                self.keptTaps.append(response)
                if self.keptTaps.count > Self.keptTapLimit { self.keptTaps.removeFirst() }
                for handler in self.taps.values { handler(response) }
                completionHandler()
            }
        }
    }
#endif
