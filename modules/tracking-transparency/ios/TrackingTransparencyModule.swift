import AppTrackingTransparency
import CrosstiveRuntime

/// The Swift implementation of the TrackingTransparency module.
final class TrackingTransparencyModule: TrackingTransparencySpec {
    init() {}

    func status() -> TrackingStatus {
        Self.status(from: ATTrackingManager.trackingAuthorizationStatus)
    }

    func request() async -> TrackingStatus {
        // iOS asks only while the app is active, which it is not right after another question.
        if status() == .notAsked { _ = await AppScreen.ready() }
        return Self.status(from: await ATTrackingManager.requestTrackingAuthorization())
    }

    private static func status(from status: ATTrackingManager.AuthorizationStatus) -> TrackingStatus
    {
        switch status {
        case .notDetermined: .notAsked
        case .authorized: .granted
        default: .denied
        }
    }
}
