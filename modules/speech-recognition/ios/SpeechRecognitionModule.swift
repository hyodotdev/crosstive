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
    /// `stop` was called before listening began.
    private var stopsEarly = false
    private var current: Listening?

    nonisolated func available() async -> Bool {
        if #available(iOS 26, *), await !DictationTranscriber.supportedLocales.isEmpty {
            return true
        }
        return SFSpeechRecognizer()?.isAvailable ?? false
    }

    nonisolated func locales() async -> [String] {
        var locales = SFSpeechRecognizer.supportedLocales()
        if #available(iOS 26, *) {
            locales = Set(await DictationTranscriber.supportedLocales)
            if SpeechTranscriber.isAvailable {
                await locales.formUnion(SpeechTranscriber.supportedLocales)
            }
        }
        return Set(locales.map { $0.identifier.replacingOccurrences(of: "_", with: "-") }).sorted()
    }

    nonisolated func requestPermission() async throws(SpeechRecognitionError) -> SpeechAccess {
        guard await permission() == .notAsked else { return await permission() }
        // iOS shows no question then, and never answers.
        guard await UIApplication.shared.applicationState == .active else { throw .busy }
        guard await AVCaptureDevice.requestAccess(for: .audio) else { return .denied }
        if #unavailable(iOS 26) { _ = await Self.maySendSpeech() }
        return await permission()
    }

    nonisolated func permission() async -> SpeechAccess {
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

    func listen(options: ListenOptions?) async throws(SpeechRecognitionError) -> String {
        guard !isListening, UIApplication.shared.applicationState != .background else {
            throw .busy
        }
        isListening = true
        stopsEarly = false
        defer {
            isListening = false
            current = nil
        }
        guard await permission() == .granted else { throw .permissionDenied }
        do {
            let recognizer = try await Self.recognizer(
                locale: options?.locale, phrases: options?.phrases,
                onDevice: options?.onDevice == true)
            let listening = Listening(recognizer, continuous: options?.continuous == true)
            if stopsEarly { return "" }
            current = listening
            let said = try await listening.run { [text] in text.send($0) }
            await text.delivered()
            return said
        } catch { throw .init(error) }
    }

    nonisolated func stop() {
        Task { @MainActor in
            stopsEarly = true
            current?.stop()
        }
    }

    nonisolated func heard() -> AsyncStream<String> { text.stream() }

    nonisolated func transcribeIOS(uri: String, options: TranscribeOptions?)
        async throws(SpeechRecognitionError)
        -> Transcript
    {
        guard let url = URL(string: uri) else { throw .fileUnreadable }
        let recording = try await Recording(url)
        do {
            let recognizer = try await Self.recognizer(
                locale: options?.locale, phrases: options?.phrases, onDevice: false,
                recording: recording)
            defer { recognizer.cancel() }
            var last = Hearing(text: "")
            for try await hearing in recognizer.results { last = hearing }
            return Transcript(last)
        } catch { throw .init(error) }
    }

    nonisolated func javaScriptStopped() {
        Task { @MainActor in
            stopsEarly = true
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

/// One `listen`, from the first sound to the last word.
@MainActor
private final class Listening {
    /// Seconds without a new word that end it: before the first one, and after one.
    private static let patience = (start: 8.0, pause: 1.6)

    private let recognizer: any Recognizer
    private let continuous: Bool
    private let microphone = Microphone()
    private var silence: Task<Void, Never>?
    private var stopped = false

    init(_ recognizer: any Recognizer, continuous: Bool) {
        self.recognizer = recognizer
        self.continuous = continuous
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
    fileprivate init(_ error: any Error) {
        if let error = error as? Self {
            self = error
        } else if error is CancellationError {
            self = .failed(message: "Listening was cancelled.")
        } else if (error as? URLError)?.code == .notConnectedToInternet {
            self = .offline
        } else {
            self = .failed(message: error.localizedDescription)
        }
    }
}
