import AppTrackingTransparency
import CrosstiveRuntime

/// The Swift implementation of the TrackingTransparency module.
final class TrackingTransparencyModule: TrackingTransparencySpec {
    init() {}

    func permission() -> TrackingPermission {
        Self.permission(from: ATTrackingManager.trackingAuthorizationStatus)
    }

    func requestPermission() async -> TrackingPermission {
        // iOS asks only while the app is active, which it is not right after another question.
        if permission() == .notAsked { _ = await AppScreen.ready() }
        return Self.permission(from: await ATTrackingManager.requestTrackingAuthorization())
    }

    private static func permission(from status: ATTrackingManager.AuthorizationStatus)
        -> TrackingPermission
    {
        switch status {
        case .notDetermined: .notAsked
        case .authorized: .granted
        default: .denied
        }
    }
}
