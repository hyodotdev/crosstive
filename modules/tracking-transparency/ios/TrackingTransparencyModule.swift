import AppTrackingTransparency

/// The Swift implementation of the TrackingTransparency module.
final class TrackingTransparencyModule: TrackingTransparencySpec {
    init() {}

    func status() -> TrackingStatus {
        Self.status(from: ATTrackingManager.trackingAuthorizationStatus)
    }

    func request() async -> TrackingStatus {
        Self.status(from: await ATTrackingManager.requestTrackingAuthorization())
    }

    private static func status(from status: ATTrackingManager.AuthorizationStatus) -> TrackingStatus
    {
        switch status {
        case .notDetermined: .undetermined
        case .authorized: .granted
        default: .denied
        }
    }
}
