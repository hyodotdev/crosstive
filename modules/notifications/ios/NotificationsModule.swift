import CrosstiveRuntime
import UIKit
import UniformTypeIdentifiers
import UserNotifications

/// The Swift implementation of the Notifications module. Notifications and taps reach it
/// through `AppEvents`, so it never sets the notification center's delegate.
final class NotificationsModule: NotificationsSpec, @unchecked Sendable {
    private let center = UNUserNotificationCenter.current()
    private let lock = NSLock()
    private var presentation = ForegroundPresentation(banner: nil, sound: nil, badge: nil)
    private let latest = LatestCall()
    private let arrivals = Broadcast<Notification>()
    /// Open streams of `opened`. Taps wait in `waitingTaps` while there is none.
    private var tapStreams: [UUID: AsyncStream<NotificationResponse>.Continuation] = [:]
    private var waitingTaps: [NotificationResponse] = []

    init() {
        DispatchQueue.main.async { [weak self] in
            _ = AppEvents.shared.onNotification { self?.arrive($0) }
            _ = AppEvents.shared.onResponse { self?.tap($0) }
        }
    }

    func permission() async -> NotificationPermission {
        switch await center.notificationSettings().authorizationStatus {
        case .notDetermined: return .notAsked
        case .provisional: return .provisional
        case .authorized, .ephemeral: return .granted
        case .denied: return .denied
        @unknown default: return .denied
        }
    }

    func requestPermission(options: PermissionOptions) async -> NotificationPermission {
        let current = await permission()
        let provisional = options.provisionalIOS ?? false
        // A provisional answer is not the user's, so a full request still asks.
        guard current == .notAsked || (current == .provisional && !provisional) else {
            return current
        }
        var asked: UNAuthorizationOptions = []
        if options.alert ?? true { asked.insert(.alert) }
        if options.badge ?? true { asked.insert(.badge) }
        if options.sound ?? true { asked.insert(.sound) }
        if provisional { asked.insert(.provisional) }
        _ = try? await center.requestAuthorization(options: asked)
        return await permission()
    }

    func openSettings() async {
        await Self.openNotificationSettings()
    }

    func show(content: NotificationContent) async throws(NotificationsError) -> String {
        try await add(content)
    }

    func schedule(content: NotificationContent, at: Double) async throws(NotificationsError)
        -> String
    {
        try await add(content, at: at)
    }

    func scheduled() async -> [String] {
        await center.pendingNotificationRequests().map(\.identifier)
    }

    func cancel(id: String) async {
        latest.ifNewest(id, CallOrder.current, isCancel: true) { remove(id) }
    }

    private func remove(_ id: String) {
        center.removePendingNotificationRequests(withIdentifiers: [id])
        center.removeDeliveredNotifications(withIdentifiers: [id])
    }

    func cancelAll() async {
        latest.cancelAll {
            center.removeAllPendingNotificationRequests()
            center.removeAllDeliveredNotifications()
        }
    }

    func badge() async -> UInt32 {
        await MainActor.run { UInt32(max(0, UIApplication.shared.applicationIconBadgeNumber)) }
    }

    func setBadge(count: UInt32) async {
        if #available(iOS 16.0, *) {
            try? await center.setBadgeCount(Int(count))
        } else {
            await MainActor.run { UIApplication.shared.applicationIconBadgeNumber = Int(count) }
        }
    }

    func setForegroundPresentation(presentation: ForegroundPresentation) {
        lock.withLock { self.presentation = presentation }
    }

    func pushTokenIOS() async throws(NotificationsError) -> String {
        switch await Self.deviceToken() {
        case .success(let token):
            return token.map { String(format: "%02x", $0) }.joined()
        case .failure(is TokenRequest.NoAnswer):
            throw .timedOut
        case .failure(let error) where AppEvents.isWithoutPushEntitlement(error):
            throw .notConfigured
        case .failure(let error):
            throw .unavailable(message: error.localizedDescription)
        }
    }

    func received() -> AsyncStream<Notification> {
        arrivals.stream()
    }

    func opened() -> AsyncStream<NotificationResponse> {
        AsyncStream { continuation in
            let id = UUID()
            lock.withLock {
                for tap in waitingTaps { continuation.yield(tap) }
                waitingTaps = []
                tapStreams[id] = continuation
            }
            continuation.onTermination = { [weak self] _ in
                guard let self else { return }
                self.lock.withLock { _ = self.tapStreams.removeValue(forKey: id) }
            }
        }
    }

    private func arrive(_ arrived: UNNotification) -> UNNotificationPresentationOptions {
        arrivals.send(Self.notification(arrived.request))
        let shown = lock.withLock { presentation }
        var options: UNNotificationPresentationOptions = []
        if shown.banner ?? true { options.formUnion([.banner, .list]) }
        if shown.sound ?? true { options.insert(.sound) }
        if shown.badge ?? true { options.insert(.badge) }
        return options
    }

    private func tap(_ response: UNNotificationResponse) {
        let action = response.actionIdentifier
        let tap = NotificationResponse(
            notification: Self.notification(response.notification.request),
            actionId: action == UNNotificationDefaultActionIdentifier ? nil : action
        )
        lock.withLock {
            if tapStreams.isEmpty {
                waitingTaps.append(tap)
            } else {
                for stream in tapStreams.values { stream.yield(tap) }
            }
        }
    }

    private func add(_ content: NotificationContent, at: Double = 0)
        async throws(NotificationsError) -> String
    {
        switch await center.notificationSettings().authorizationStatus {
        case .notDetermined, .denied: throw .permissionDenied
        default: break
        }
        let shown = UNMutableNotificationContent()
        shown.title = content.title ?? ""
        shown.subtitle = content.subtitle ?? ""
        shown.body = content.body ?? ""
        shown.userInfo = content.data ?? [:]
        shown.sound = (content.sound ?? true) ? .default : nil
        shown.badge = content.badge.map { NSNumber(value: $0) }
        shown.threadIdentifier = content.group ?? ""
        if let uri = content.imageUri {
            shown.attachments = [try await Self.attachment(uri)]
        }
        let id = content.id ?? UUID().uuidString
        let call = CallOrder.current
        // The picture took its time, so the seconds count from here.
        let seconds = at / 1000 - Date().timeIntervalSince1970
        let trigger =
            seconds > 0
            ? UNTimeIntervalNotificationTrigger(timeInterval: seconds, repeats: false) : nil
        let request = UNNotificationRequest(identifier: id, content: shown, trigger: trigger)
        let error: (any Error)? = await withCheckedContinuation { added in
            let isNewest = latest.ifNewest(id, call) {
                center.add(request) { added.resume(returning: $0) }
            }
            if !isNewest {
                for file in shown.attachments { try? FileManager.default.removeItem(at: file.url) }
                added.resume(returning: nil)
            }
        }
        // iOS adds and removes on its own time, so a cancel from meanwhile may have come too early.
        if latest.isCancelled(id, after: call) { remove(id) }
        if let error { throw .failed(message: error.localizedDescription) }
        return id
    }

    private static func notification(_ request: UNNotificationRequest) -> Notification {
        let content = request.content
        return Notification(
            id: request.identifier,
            title: content.title.isEmpty ? nil : content.title,
            subtitle: content.subtitle.isEmpty ? nil : content.subtitle,
            body: content.body.isEmpty ? nil : content.body,
            data: data(content.userInfo),
            remote: request.trigger is UNPushNotificationTrigger
        )
    }

    /// The custom keys of a notification. APNs and Firebase put their own beside them.
    private static func data(_ userInfo: [AnyHashable: Any]) -> [String: String] {
        var data: [String: String] = [:]
        for (key, value) in userInfo {
            guard let key = key.base as? String, key != "aps", key != "fcm_options",
                !["gcm.", "google."].contains(where: key.hasPrefix)
            else { continue }
            data[key] = value as? String ?? json(value)
        }
        return data
    }

    private static func json(_ value: Any) -> String {
        guard JSONSerialization.isValidJSONObject([value]),
            let bytes = try? JSONSerialization.data(
                withJSONObject: value, options: .fragmentsAllowed)
        else { return String(describing: value) }
        return String(decoding: bytes, as: UTF8.self)
    }

    private static func attachment(_ uri: String) async throws(NotificationsError)
        -> UNNotificationAttachment
    {
        guard let url = URL(string: uri) else { throw .unreadable }
        // iOS moves an attachment's file into its own store, so it gets a copy.
        let copy = FileManager.default.temporaryDirectory
            .appendingPathComponent("notification-\(UUID().uuidString)")
        do {
            let file: URL
            switch url.scheme?.lowercased() {
            case "file":
                file = withExtension(copy, url.pathExtension)
                try FileManager.default.copyItem(at: url, to: file)
            case "https":
                let (downloaded, response) = try await URLSession.shared.download(from: url)
                guard let status = (response as? HTTPURLResponse)?.statusCode,
                    (200..<300).contains(status)
                else { throw NotificationsError.unreadable }
                // iOS tells the picture's type by the file's extension, and a URL may end in another one.
                let isPicture =
                    UTType(filenameExtension: url.pathExtension)?.conforms(to: .image) == true
                let type = response.mimeType.flatMap { UTType(mimeType: $0) }
                file = withExtension(
                    copy,
                    isPicture
                        ? url.pathExtension : type?.preferredFilenameExtension ?? url.pathExtension)
                try FileManager.default.moveItem(at: downloaded, to: file)
            default:
                throw NotificationsError.unreadable
            }
            return try UNNotificationAttachment(identifier: "image", url: file, options: nil)
        } catch {
            throw .unreadable
        }
    }

    private static func withExtension(_ url: URL, _ pathExtension: String) -> URL {
        pathExtension.isEmpty ? url : url.appendingPathExtension(pathExtension)
    }

    @MainActor
    private static func openNotificationSettings() async {
        let name: String
        if #available(iOS 16.0, *) {
            name = UIApplication.openNotificationSettingsURLString
        } else {
            name = UIApplication.openSettingsURLString
        }
        guard let url = URL(string: name) else { return }
        await UIApplication.shared.open(url)
    }

    /// Registers with Apple's push service and waits for the answer the app delegate passes
    /// to `AppEvents`, which holds the newest one.
    @MainActor
    private static func deviceToken() async -> Result<Data, any Error> {
        await withCheckedContinuation { TokenRequest($0).start() }
    }
}

/// One wait for the device token.
@MainActor
private final class TokenRequest {
    struct NoAnswer: Error {}

    private var continuation: CheckedContinuation<Result<Data, any Error>, Never>?
    private var subscription: AppEvents.Subscription?

    init(_ continuation: CheckedContinuation<Result<Data, any Error>, Never>) {
        self.continuation = continuation
    }

    func start() {
        var asked = false
        subscription = AppEvents.shared.onDeviceToken { answer in
            // An earlier failure is not the answer to this request.
            if !asked, case .failure = answer { return }
            self.finish(answer)
        }
        // A held answer arrives before `subscription` is set.
        if continuation == nil { subscription?.cancel() }
        asked = true
        UIApplication.shared.registerForRemoteNotifications()
        Task {
            try? await Task.sleep(nanoseconds: 30 * NSEC_PER_SEC)
            finish(.failure(NoAnswer()))
        }
    }

    private func finish(_ answer: Result<Data, any Error>) {
        continuation?.resume(returning: answer)
        continuation = nil
        subscription?.cancel()
        subscription = nil
    }
}
