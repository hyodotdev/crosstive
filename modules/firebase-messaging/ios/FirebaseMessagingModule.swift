import CrosstiveRuntime
import FirebaseCore
import FirebaseMessaging
import UIKit
import UserNotifications

/// The Swift implementation of the FirebaseMessaging module.
final class FirebaseMessagingModule: FirebaseMessagingSpec {
    private let push = Push()

    /// Runs while the app launches, so that the message iOS started it for arrives.
    init() {
        onMain { push.listen() }
    }

    func register() async throws(FirebaseMessagingError) -> String {
        try await push.register()
    }

    func unregister() async throws(FirebaseMessagingError) {
        try await push.unregister()
    }

    func subscribe(topic: String) async throws(FirebaseMessagingError) {
        try await push.changeTopic(topic) {
            Messaging.messaging().subscribe(toTopic: $0, completion: $1)
        }
    }

    func unsubscribe(topic: String) async throws(FirebaseMessagingError) {
        try await push.changeTopic(topic) {
            Messaging.messaging().unsubscribe(fromTopic: $0, completion: $1)
        }
    }

    func registered() -> AsyncStream<FirebaseRegistration> {
        let stream = push.registrations.stream()
        Task { @MainActor [push] in try? push.start() }
        return stream
    }

    func received() -> AsyncStream<RemoteMessage> {
        push.messages.stream()
    }
}

/// Firebase's app and registration, Apple's push token, and the messages iOS
/// hands the app.
@MainActor
private final class Push: NSObject, MessagingDelegate {
    nonisolated let registrations = Broadcast<FirebaseRegistration>()
    /// The message that started JavaScript waits for its listener.
    nonisolated let messages = Broadcast<RemoteMessage>(waits: true)
    private var subscriptions: [AppEvents.Subscription] = []
    private var started = false
    /// The newest call. Calls run one after the other, so that the last word of `register` and
    /// `unregister` counts.
    private var last: Task<Void, Never>?
    /// Calls that wait for iOS's answer to the push token request, each
    /// resumed with the failure or `nil`.
    private var deviceTokenWaiters: [UUID: CheckedContinuation<FirebaseMessagingError?, Never>] =
        [:]
    /// The installation ID Firebase reported last.
    private var installationID: String?
    private var registrationWaiters: [UUID: CheckedContinuation<String?, Never>] = [:]
    /// Ids of the latest messages: iOS can hand one message to two callbacks.
    private var reportedMessages: [String] = []

    nonisolated override init() {
        super.init()
    }

    /// Subscribes to the messages iOS hands the app. Firebase starts with the first one.
    func listen() {
        let events = AppEvents.shared
        subscriptions = [
            events.onRemoteNotification { [weak self] userInfo in
                guard let self, report(userInfo, title: nil, body: nil) else { return .noData }
                if UIApplication.shared.applicationState == .background { await handled() }
                return .newData
            },
            events.onNotification { [weak self] notification in
                let content = notification.request.content
                self?.report(content.userInfo, title: content.title, body: content.body)
                // The notifications module decides how it is shown.
                return nil
            },
        ]
    }

    /// Starts JavaScript and gives its listener ten seconds. iOS pauses the
    /// app when this returns, and ends it after 30 seconds without an answer.
    private func handled() async {
        AppEvents.shared.startJavaScript()
        let (ends, end) = AsyncStream<Void>.makeStream()
        Task { [messages] in
            await messages.delivered()
            try? await Task.sleep(nanoseconds: 10 * NSEC_PER_SEC)
            end.finish()
        }
        Task {
            try? await Task.sleep(nanoseconds: 25 * NSEC_PER_SEC)
            end.finish()
        }
        for await _ in ends {}
    }

    /// Configures Firebase from `Info.plist` unless another module did.
    func start() throws(FirebaseMessagingError) {
        guard !started else { return }
        if FirebaseApp.app() == nil {
            guard let options = Self.options() else { throw .notConfigured }
            FirebaseApp.configure(options: options)
        }
        started = true
        Messaging.messaging().delegate = self
        subscriptions.append(AppEvents.shared.onDeviceToken { [weak self] in self?.answer($0) })
    }

    func register() async throws(FirebaseMessagingError) -> String {
        try await inTurn { () throws(FirebaseMessagingError) in
            let id = try await self.connect()
            // Firebase may now refresh the registration at later starts by itself.
            Messaging.messaging().isAutoInitEnabled = true
            return id
        }
    }

    private func inTurn<T: Sendable>(
        _ work: @escaping @MainActor () async throws(FirebaseMessagingError) -> T
    ) async throws(FirebaseMessagingError) -> T {
        let task = Task { [last] () -> Result<T, FirebaseMessagingError> in
            await last?.value
            do throws(FirebaseMessagingError) {
                return .success(try await work())
            } catch {
                return .failure(error)
            }
        }
        last = Task { _ = await task.value }
        return try await task.value.get()
    }

    private func connect() async throws(FirebaseMessagingError) -> String {
        try start()
        try await registerWithApple()
        // Firebase reports the ID to the delegate, inside this call when it has one already.
        let failure = await withCheckedContinuation { continuation in
            Messaging.messaging().register { continuation.resume(returning: $0) }
        }
        if let failure { throw FirebaseMessagingError(failure) }
        // Firebase reports nothing when an ID it registered again did not change.
        if let installationID { return installationID }
        guard let reported = await nextRegistration() else {
            throw .network
        }
        return reported
    }

    func unregister() async throws(FirebaseMessagingError) {
        try await inTurn { () throws(FirebaseMessagingError) in try await self.disconnect() }
    }

    private func disconnect() async throws(FirebaseMessagingError) {
        try start()
        // Otherwise Firebase registers again by itself at the next start.
        let autoInit = Messaging.messaging().isAutoInitEnabled
        Messaging.messaging().isAutoInitEnabled = false
        let failure = await withCheckedContinuation { continuation in
            Messaging.messaging().unregister { continuation.resume(returning: $0) }
        }
        if let failure {
            // Still registered, so Firebase keeps refreshing it as before.
            Messaging.messaging().isAutoInitEnabled = autoInit
            throw FirebaseMessagingError(failure)
        }
        installationID = nil
    }

    /// Firebase changes a topic of a registration, so the app registers first.
    func changeTopic(
        _ topic: String,
        _ change:
            @escaping @MainActor @Sendable (
                String, @escaping @Sendable ((any Error)?) -> Void
            ) -> Void
    ) async throws(FirebaseMessagingError) {
        guard topic.range(of: "^[A-Za-z0-9_.~%-]+\\z", options: .regularExpression) != nil else {
            throw .invalidInput(
                message: "`\(topic)` is not a topic; use letters, digits, and `-_.~%`.")
        }
        try await inTurn { () throws(FirebaseMessagingError) in
            if self.installationID == nil { _ = try await self.connect() }
            // Without a network Firebase keeps the change and answers only once it is made.
            let (answers, answer) = AsyncStream<FirebaseMessagingError?>.makeStream()
            change(topic) { answer.yield($0.map(FirebaseMessagingError.init)) }
            let limit = Task {
                try? await Task.sleep(nanoseconds: 30 * NSEC_PER_SEC)
                answer.yield(.network)
            }
            defer { limit.cancel() }
            for await failure in answers {
                if let failure { throw failure }
                return
            }
        }
    }

    nonisolated func messaging(
        _ messaging: Messaging, didReceiveRegistration installationId: String?
    ) {
        guard let installationId else { return }
        // Firebase calls its delegate on the main thread.
        MainActor.assumeIsolated { registered(installationId) }
    }

    private func registered(_ id: String) {
        installationID = id
        let waiters = registrationWaiters.values
        registrationWaiters = [:]
        for waiter in waiters { waiter.resume(returning: id) }
        registrations.send(FirebaseRegistration(installationId: id))
    }

    /// The next ID Firebase reports, or `nil` after 30 seconds.
    private func nextRegistration() async -> String? {
        let id = UUID()
        return await withCheckedContinuation { continuation in
            registrationWaiters[id] = continuation
            Task { [weak self] in
                try? await Task.sleep(nanoseconds: 30 * NSEC_PER_SEC)
                self?.registrationWaiters.removeValue(forKey: id)?.resume(returning: nil)
            }
        }
    }

    /// Waits until Firebase has Apple's push token, which no permission guards.
    private func registerWithApple() async throws(FirebaseMessagingError) {
        guard Messaging.messaging().apnsToken == nil else { return }
        let id = UUID()
        let failure = await withCheckedContinuation { continuation in
            deviceTokenWaiters[id] = continuation
            UIApplication.shared.registerForRemoteNotifications()
            Task { [weak self] in
                try? await Task.sleep(nanoseconds: 30 * NSEC_PER_SEC)
                self?.deviceTokenWaiters.removeValue(forKey: id)?.resume(returning: .network)
            }
        }
        if let failure { throw failure }
    }

    private func answer(_ result: Result<Data, any Error>) {
        var failure: FirebaseMessagingError?
        switch result {
        case .success(let token): Messaging.messaging().apnsToken = token
        case .failure(let error):
            failure =
                AppEvents.isWithoutPushEntitlement(error)
                ? .notConfigured : .unavailable(message: error.localizedDescription)
        }
        let waiters = deviceTokenWaiters.values
        deviceTokenWaiters = [:]
        for waiter in waiters { waiter.resume(returning: failure) }
    }

    /// Reports a message from Firebase, and returns whether it was one.
    @discardableResult
    private func report(_ userInfo: [AnyHashable: Any], title: String?, body: String?) -> Bool {
        guard let id = userInfo["gcm.message_id"] as? String else { return false }
        guard !reportedMessages.contains(id) else { return true }
        reportedMessages = Array((reportedMessages + [id]).suffix(16))
        if (try? start()) != nil { Messaging.messaging().appDidReceiveMessage(userInfo) }
        let aps = userInfo["aps"] as? [String: Any]
        let alert = aps?["alert"] as? [String: Any]
        var data: [String: String] = [:]
        for case (let key as String, let value) in userInfo where !Self.isFirebaseKey(key) {
            data[key] = Self.text(value)
        }
        messages.send(
            RemoteMessage(
                messageId: id,
                data: data,
                title: Self.nonEmpty(title) ?? (alert?["title"] as? String),
                body: Self.nonEmpty(body) ?? (alert?["body"] as? String)
                    ?? (aps?["alert"] as? String),
                imageUri: (userInfo["fcm_options"] as? [String: Any])?["image"] as? String
            ))
        return true
    }

    /// The options the app sets under `ios.infoPlist`.
    private static func options() -> FirebaseOptions? {
        func setting(_ key: String) -> String? {
            nonEmpty(Bundle.main.object(forInfoDictionaryKey: key) as? String)
        }
        guard let appID = setting("FirebaseAppID"), let senderID = setting("FirebaseSenderID"),
            let apiKey = setting("FirebaseAPIKey"), let projectID = setting("FirebaseProjectID")
        else { return nil }
        let options = FirebaseOptions(googleAppID: appID, gcmSenderID: senderID)
        options.apiKey = apiKey
        options.projectID = projectID
        return options
    }

    /// Keys Apple and Firebase add, which are not the message's `data`.
    private static func isFirebaseKey(_ key: String) -> Bool {
        key == "aps" || key == "fcm_options" || key.hasPrefix("gcm.") || key.hasPrefix("google.")
    }

    private static func text(_ value: Any) -> String {
        if let text = value as? String { return text }
        guard JSONSerialization.isValidJSONObject([value]),
            let json = try? JSONSerialization.data(
                withJSONObject: value, options: [.fragmentsAllowed, .sortedKeys])
        else { return String(describing: value) }
        return String(decoding: json, as: UTF8.self)
    }

    private static func nonEmpty(_ text: String?) -> String? {
        text.flatMap { $0.isEmpty ? nil : $0 }
    }
}

extension FirebaseMessagingError {
    /// Firebase passes on what the system says of the network, or puts it below its own error.
    fileprivate init(_ error: any Error) {
        var cause: NSError? = error as NSError
        while let one = cause {
            if one.domain == NSURLErrorDomain {
                self = .network
                return
            }
            cause = one.userInfo[NSUnderlyingErrorKey] as? NSError
        }
        self = .failed(message: error.localizedDescription)
    }
}
