import AVFoundation
import CrosstiveRuntime
import Speech
import UIKit

/// The Swift implementation of the SpeechRecognition module.
@MainActor
final class SpeechRecognitionModule: SpeechRecognitionSpec {
    nonisolated init() {}

    nonisolated private let text = Broadcast<String>()
    private var isListening = false
    private var starting: Starting?
    private var current: Listening?
    /// The calls of `stop`, for a `listen` that still begins.
    nonisolated private let stops = Stops()

    nonisolated func isAvailable() async -> Bool {
        if #available(iOS 26, *), await !DictationTranscriber.supportedLocales.isEmpty {
            return true
        }
        return SFSpeechRecognizer()?.isAvailable ?? false
    }

    nonisolated func languages() async -> [String] {
        var locales = SFSpeechRecognizer.supportedLocales()
        if #available(iOS 26, *) {
            locales = Set(await DictationTranscriber.supportedLocales)
            if SpeechTranscriber.isAvailable {
                await locales.formUnion(SpeechTranscriber.supportedLocales)
            }
        }
        return Set(locales.map { $0.identifier.replacingOccurrences(of: "_", with: "-") }).sorted()
    }

    nonisolated func requestPermission() async throws(SpeechRecognitionError)
        -> SpeechRecognitionPermission
    {
        guard await permission() == .notAsked else { return await permission() }
        // iOS shows no question then, and never answers.
        guard await AppScreen.ready() != nil else { throw .busy }
        guard await AVCaptureDevice.requestAccess(for: .audio) else { return .denied }
        if #unavailable(iOS 26) { _ = await Self.maySendSpeech() }
        return await permission()
    }

    nonisolated func permission() async -> SpeechRecognitionPermission {
        let microphone = AVCaptureDevice.authorizationStatus(for: .audio)
        guard microphone == .authorized else {
            return microphone == .notDetermined ? .notAsked : .denied
        }
        // From iOS 26 on, speech stays on the device, and iOS asks for the microphone only.
        if #available(iOS 26, *) { return .granted }
        switch SFSpeechRecognizer.authorizationStatus() {
        case .authorized: return .granted
        case .notDetermined: return .notAsked
        default: return .denied
        }
    }

    nonisolated func listen(options: ListenOptions?) async throws(SpeechRecognitionError) -> String
    {
        try await listen(options, after: CallOrder.current)
    }

    /// Does not begin when `stop` came after `call`.
    private func listen(_ options: ListenOptions?, after call: Int)
        async throws(SpeechRecognitionError) -> String
    {
        guard !isListening, UIApplication.shared.applicationState != .background else {
            throw .busy
        }
        isListening = true
        defer {
            isListening = false
            starting = nil
            current = nil
        }
        guard await permission() == .granted else { throw .permissionDenied }
        do {
            guard !stops.came(after: call) else { return "" }
            let starting = Starting(call: call)
            self.starting = starting
            let made = try await starting.recognizer {
                try await Self.recognizer(
                    locale: options?.language, phrases: options?.phrases,
                    onDevice: options?.onDevice == true)
            }
            guard let recognizer = made else { return "" }
            guard !stops.came(after: call) else {
                recognizer.cancel()
                return ""
            }
            let listening = Listening(
                recognizer, continuous: options?.continuous == true, call: call)
            current = listening
            let said = try await listening.run { [text] in text.send($0) }
            await text.delivered()
            return said
        } catch { throw .init(error) }
    }

    nonisolated func stop() {
        let stop = stops.add()
        Task { @MainActor in
            // Not one that began since.
            if let starting, starting.call < stop { starting.end(.success(nil)) }
            if let current, current.call < stop { current.stop() }
        }
    }

    nonisolated func heard() -> AsyncStream<String> { text.stream() }

    nonisolated func transcribeIOS(uri: String, options: TranscribeOptions?)
        async throws(SpeechRecognitionError)
        -> Transcript
    {
        guard let url = URL(string: uri) else { throw .unreadable }
        let recording = try await Recording(url)
        do {
            let recognizer = try await Self.recognizer(
                locale: options?.language, phrases: options?.phrases, onDevice: false,
                recording: recording)
            defer { recognizer.cancel() }
            var last = Hearing(text: "")
            for try await hearing in recognizer.results { last = hearing }
            return Transcript(last)
        } catch { throw .init(error) }
    }

    nonisolated func javaScriptStopped() {
        stops.add()
        Task { @MainActor in
            starting?.end(.success(nil))
            current?.cancel()
        }
    }

    /// Asks for what the older recognizer needs, unless the user answered.
    private nonisolated static func maySendSpeech() async -> Bool {
        await withCheckedContinuation { answer in
            SFSpeechRecognizer.requestAuthorization { answer.resume(returning: $0 == .authorized) }
        }
    }

    /// The best recognizer here, for `recording` or for the microphone.
    private nonisolated static func recognizer(
        locale: String?, phrases: [String]?, onDevice: Bool, recording: Recording? = nil
    ) async throws -> any Recognizer {
        let locale = Locale(identifier: locale ?? Locale.preferredLanguages.first ?? "en-US")
        if #available(iOS 26, *),
            let recognizer = try await AnalyzerRecognizer(
                locale: locale, phrases: phrases ?? [], recording: recording)
        {
            return recognizer
        }
        guard await maySendSpeech() else { throw SpeechRecognitionError.permissionDenied }
        return try RequestRecognizer(
            recording: recording,
            locale: locale, phrases: phrases ?? [], onDevice: onDevice)
    }
}

/// A `listen` whose recognizer is still made, which can take a download.
@MainActor
private final class Starting {
    /// Its place among all calls.
    let call: Int
    private var waiting: CheckedContinuation<(any Recognizer)?, any Error>?

    init(call: Int) { self.call = call }

    /// What `make` makes, or `nil` once `end` came first.
    func recognizer(
        _ make: @escaping @Sendable () async throws -> any Recognizer
    ) async throws -> (any Recognizer)? {
        try await withCheckedThrowingContinuation { continuation in
            waiting = continuation
            Task {
                do {
                    let recognizer = try await make()
                    if !end(.success(recognizer)) { recognizer.cancel() }
                } catch {
                    end(.failure(error))
                }
            }
        }
    }

    /// Returns whether `recognizer` still waited.
    @discardableResult
    func end(_ result: Result<(any Recognizer)?, any Error>) -> Bool {
        guard let waiting else { return false }
        self.waiting = nil
        waiting.resume(with: result)
        return true
    }
}

/// One `listen`, from the first sound to the last word.
@MainActor
private final class Listening {
    /// Seconds without a new word that end it: before the first one, and after one.
    private static let patience = (start: 8.0, pause: 1.6)

    private let recognizer: any Recognizer
    private let continuous: Bool
    /// Its place among all calls.
    let call: Int
    private let microphone = Microphone()
    private var silence: Task<Void, Never>?
    private var stopped = false

    init(_ recognizer: any Recognizer, continuous: Bool, call: Int) {
        self.recognizer = recognizer
        self.continuous = continuous
        self.call = call
    }

    func run(_ report: (String) -> Void) async throws -> String {
        defer {
            silence?.cancel()
            microphone.stop()
            recognizer.cancel()
        }
        let recognizer = recognizer
        try microphone.start(
            { recognizer.append($0) },
            lost: { [weak self] in Task { @MainActor in self?.stop() } })
        wait(Self.patience.start)
        var text = ""
        for try await hearing in recognizer.results where hearing.text != text {
            text = hearing.text
            report(text)
            wait(Self.patience.pause)
        }
        return text.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    /// The recognizer still reports what it heard before.
    func stop() {
        guard !stopped else { return }
        stopped = true
        microphone.stop()
        recognizer.end()
    }

    func cancel() { recognizer.cancel() }

    private func wait(_ seconds: Double) {
        guard !continuous, !stopped else { return }
        silence?.cancel()
        silence = Task { [weak self] in
            try? await Task.sleep(nanoseconds: UInt64(seconds * 1e9))
            if !Task.isCancelled { self?.stop() }
        }
    }
}

extension SpeechRecognitionError {
    private static let noConnection: Set<URLError.Code> = [
        .notConnectedToInternet, .networkConnectionLost, .dataNotAllowed,
        .internationalRoamingOff, .callIsActive,
    ]

    fileprivate init(_ error: any Error) {
        if let error = error as? Self {
            self = error
        } else if error is CancellationError {
            self = .failed(message: "Listening was cancelled.")
        } else if let code = (error as? URLError)?.code, Self.noConnection.contains(code) {
            self = .network
        } else {
            self = .failed(message: error.localizedDescription)
        }
    }
}
