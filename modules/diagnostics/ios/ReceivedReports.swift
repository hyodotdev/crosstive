#if os(iOS)
    import Foundation
    import MetricKit

    /// What MetricKit tells about earlier runs. It hands over each report once, so they are
    /// stored until the app has seen them.
    final class ReceivedReports: NSObject, @unchecked Sendable {
        let store = ReportStore()
        private var task: Task<Void, Never>?

        func begin() {
            #if compiler(>=6.4)
                if #available(iOS 27, *) {
                    task = Task.detached { [store] in
                        let manager = MetricManager()
                        for await report in manager.diagnosticReports {
                            store.add([StoredReport(report)])
                        }
                    }
                    return
                }
            #endif
            MXMetricManager.shared.add(self)
        }

        deinit { task?.cancel() }
    }

    extension ReceivedReports: MXMetricManagerSubscriber {
        func didReceive(_ payloads: [MXDiagnosticPayload]) {
            store.add(payloads.flatMap(StoredReport.all(in:)))
        }
    }

    #if compiler(>=6.4)
        @available(iOS 27, *)
        extension StoredReport {
            fileprivate init(_ report: MetricKit.DiagnosticReport) {
                self.init(
                    at: report.timeRange.end, version: report.environment.applicationVersion)
                switch report.result {
                case .crash(let crash):
                    kind = .crash
                    message = Self.message(
                        crash.exceptionReason?.composedMessage, crash.terminationReason?.rawValue,
                        signal: crash.signal.map(Int32.init))
                    stack = Self.text(crash.callStackTree)
                case .hang(let hang):
                    kind = .hang
                    durationMs = Self.milliseconds(hang.hangDuration)
                    stack = Self.text(hang.callStackTree)
                case .cpuException(let exception):
                    kind = .resources
                    durationMs = Self.milliseconds(exception.totalCPUTime)
                    stack = Self.text(exception.callStackTree)
                case .diskWriteException(let exception):
                    kind = .diskWrites
                    message = exception.totalBytesWritten.formatted()
                    stack = Self.text(exception.callStackTree)
                case .appLaunch(let launch):
                    kind = .slowStart
                    durationMs = Self.milliseconds(launch.launchDuration)
                    stack = Self.text(launch.callStackTree)
                case .memoryException(let exception):
                    kind = .memory
                    stack = Self.text(exception.callStackTree)
                @unknown default:
                    kind = .crash
                }
            }

            private static func text(_ stack: CallStackTree) -> String? {
                (try? JSONEncoder().encode(stack)).map { String(decoding: $0, as: UTF8.self) }
            }
        }
    #endif

    extension StoredReport {
        /// The reports in a payload of iOS before 27, which covers a day.
        fileprivate static func all(in payload: MXDiagnosticPayload) -> [StoredReport] {
            func new(_ kind: Kind, _ one: MXDiagnostic, _ stack: MXCallStackTree) -> StoredReport {
                var report = StoredReport(at: payload.timeStampEnd, version: one.applicationVersion)
                report.kind = kind
                report.stack = String(decoding: stack.jsonRepresentation(), as: UTF8.self)
                return report
            }
            var reports = (payload.crashDiagnostics ?? []).map { crash in
                var report = new(.crash, crash, crash.callStackTree)
                var exception: String?
                if #available(iOS 17, *) { exception = crash.exceptionReason?.composedMessage }
                report.message = message(
                    exception, crash.terminationReason, signal: crash.signal?.int32Value)
                return report
            }
            reports += (payload.hangDiagnostics ?? []).map { hang in
                var report = new(.hang, hang, hang.callStackTree)
                report.durationMs = milliseconds(hang.hangDuration)
                return report
            }
            reports += (payload.cpuExceptionDiagnostics ?? []).map { exception in
                var report = new(.resources, exception, exception.callStackTree)
                report.durationMs = milliseconds(exception.totalCPUTime)
                return report
            }
            reports += (payload.diskWriteExceptionDiagnostics ?? []).map { exception in
                var report = new(.diskWrites, exception, exception.callStackTree)
                report.message = exception.totalWritesCaused.formatted()
                return report
            }
            if #available(iOS 16, *) {
                reports += (payload.appLaunchDiagnostics ?? []).map { launch in
                    var report = new(.slowStart, launch, launch.callStackTree)
                    report.durationMs = milliseconds(launch.launchDuration)
                    return report
                }
            }
            return reports
        }

        fileprivate static func milliseconds(_ duration: Measurement<UnitDuration>) -> Double {
            duration.converted(to: .milliseconds).value
        }

        /// The most telling of what is known about a crash.
        fileprivate static func message(_ exception: String?, _ reason: String?, signal: Int32?)
            -> String?
        {
            exception ?? reason ?? signal.map { String(cString: strsignal($0)) }
        }
    }
#endif
