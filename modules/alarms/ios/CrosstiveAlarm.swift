import AlarmKit

/// What the extension that draws a timer gets with the time. Compiled into the
/// app and into the extension.
@available(iOS 26.0, *)
struct CrosstiveAlarm: AlarmMetadata {
    /// Says that the time stands still.
    var paused: String
}
