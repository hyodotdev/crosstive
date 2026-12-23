#if !os(macOS)
    import AVFoundation

    /// Tells when the system takes the audio session away, as for a phone call, and when the app may go
    /// on, as long as this object lives.
    public final class AudioInterruptions: @unchecked Sendable {
        public enum Change: Sendable {
            case ended
            case mayResume
        }

        private var observers: [any NSObjectProtocol] = []

        public init(_ changed: @escaping @Sendable (Change) -> Void) {
            // Xcode 26 does not know the names of iOS 27.
            #if compiler(>=6.4)
                if #available(iOS 27.0, tvOS 27.0, *) {
                    watchActivation(changed)
                } else {
                    watchInterruptions(changed)
                }
            #else
                watchInterruptions(changed)
            #endif
        }

        deinit { observers.forEach(NotificationCenter.default.removeObserver) }

        private func observe(
            _ name: Notification.Name, _ handle: @escaping @Sendable ([AnyHashable: Any]) -> Void
        ) {
            observers.append(
                NotificationCenter.default.addObserver(forName: name, object: nil, queue: nil) {
                    handle($0.userInfo ?? [:])
                })
        }

        #if compiler(>=6.4)
            @available(iOS 27.0, tvOS 27.0, *)
            private func watchActivation(_ changed: @escaping @Sendable (Change) -> Void) {
                observe(AVAudioSession.didBecomeInactiveNotification) { info in
                    let context =
                        info[AVAudioSession.deactivationContextKey]
                        as? AVAudioSession.DeactivationContext
                    // The app ending its own session is not an interruption.
                    if context?.source == .system { changed(.ended) }
                }
                observe(AVAudioSession.resumptionRecommendationNotification) { info in
                    let context =
                        info[AVAudioSession.resumptionContextKey]
                        as? AVAudioSession.ResumptionContext
                    if context?.recommendation == .shouldResume { changed(.mayResume) }
                }
            }
        #endif

        @available(iOS, deprecated: 27.0, message: "Use watchActivation(_:)")
        @available(tvOS, deprecated: 27.0, message: "Use watchActivation(_:)")
        private func watchInterruptions(_ changed: @escaping @Sendable (Change) -> Void) {
            observe(AVAudioSession.interruptionNotification) { info in
                let type = info[AVAudioSessionInterruptionTypeKey] as? UInt
                let options = info[AVAudioSessionInterruptionOptionKey] as? UInt ?? 0
                if type == AVAudioSession.InterruptionType.began.rawValue {
                    changed(.ended)
                } else if AVAudioSession.InterruptionOptions(rawValue: options).contains(
                    .shouldResume)
                {
                    changed(.mayResume)
                }
            }
        }
    }
#endif
