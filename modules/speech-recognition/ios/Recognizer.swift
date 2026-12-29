import AVFoundation
import Speech

/// Text the recognizer has so far, from the start.
struct Hearing: Sendable {
    var text: String
    /// Each with the space before it, so that they join to the text.
    var words: [TimedText] = []
}

/// Turns sound into text. `results` gives all text each time it changes, and ends after `end`.
protocol Recognizer: Sendable {
    var results: AsyncThrowingStream<Hearing, any Error> { get }
    func append(_ buffer: AVAudioPCMBuffer)
    /// No more sound comes; the last results follow.
    func end()
    func cancel()
}

/// The recognizer of iOS 15 to 18.
final class RequestRecognizer: Recognizer, @unchecked Sendable {
    let results: AsyncThrowingStream<Hearing, any Error>
    private let request = SFSpeechAudioBufferRecognitionRequest()
    private let task: SFSpeechRecognitionTask

    /// Reads `recording`, or what `append` gives.
    init(
        recording: Recording?, locale: Locale, phrases: [String], onDevice: Bool
    ) throws(SpeechRecognitionError) {
        guard let recognizer = SFSpeechRecognizer(locale: locale),
            !onDevice || recognizer.supportsOnDeviceRecognition
        else { throw .unsupportedLanguage }
        guard recognizer.isAvailable else { throw .network }
        // Without a network where the device can do it, and so without the limits of the server.
        request.requiresOnDeviceRecognition = recognizer.supportsOnDeviceRecognition
        request.contextualStrings = phrases
        if #available(iOS 16, *) { request.addsPunctuation = true }
        let (results, output) = AsyncThrowingStream<Hearing, any Error>.makeStream()
        self.results = results
        let utterances = Utterances()
        task = recognizer.recognitionTask(with: request) { result, error in
            if let result {
                output.yield(utterances.add(result))
                if result.isFinal { output.finish() }
            }
            // The error for a recording without speech has no name, only this number.
            if let error = error as NSError? {
                let silent = error.domain == "kAFAssistantErrorDomain" && error.code == 1110
                output.finish(throwing: silent ? nil : error)
            }
        }
        if let recording {
            Task.detached { [request] in
                while let piece = await recording.next() { request.append(piece) }
                request.endAudio()
            }
        }
    }

    func append(_ buffer: AVAudioPCMBuffer) {
        request.append(buffer)
    }

    func end() { request.endAudio() }
    func cancel() { task.cancel() }
}

/// All text of a recording. After a pause, some iOS versions start their text over.
/// Used from the recognizer's queue only.
private final class Utterances: @unchecked Sendable {
    private var settled = Hearing(text: "")
    private var latest = Hearing(text: "")
    private var paused = false

    func add(_ result: SFSpeechRecognitionResult) -> Hearing {
        let text = result.bestTranscription
        let whole = text.formattedString as NSString
        var next = Hearing(text: text.formattedString)
        var read = 0
        for segment in text.segments {
            let end = NSMaxRange(segment.substringRange)
            guard end > read else { continue }
            next.words.append(
                TimedText(
                    text: whole.substring(with: NSRange(location: read, length: end - read)),
                    startMs: segment.timestamp * 1000,
                    endMs: (segment.timestamp + segment.duration) * 1000))
            read = end
        }
        if paused, startsOver(next.text) { settled = joined() }
        latest = next
        paused = result.speechRecognitionMetadata != nil
        return joined()
    }

    /// Rather than correcting what it had, which keeps the first word or makes the text longer.
    private func startsOver(_ text: String) -> Bool {
        func first(_ text: String) -> String? {
            text.lowercased().split { !$0.isLetter && !$0.isNumber }.first.map(String.init)
        }
        return text.count <= latest.text.count && first(text) != first(latest.text)
    }

    private func joined() -> Hearing {
        if settled.text.isEmpty { return latest }
        var words = latest.words
        if !words.isEmpty { words[0].text = " " + words[0].text }
        return Hearing(text: "\(settled.text) \(latest.text)", words: settled.words + words)
    }
}

/// The recognizer from iOS 26 on, which works on the device only.
@available(iOS 26, *)
final class AnalyzerRecognizer: Recognizer, @unchecked Sendable {
    let results: AsyncThrowingStream<Hearing, any Error>
    private let analyzer: SpeechAnalyzer
    private let input: AsyncStream<AnalyzerInput>.Continuation
    private let converter: Converter
    private let work: Task<Void, Never>

    /// Reads `recording`, or what `append` gives. `nil` where the device has or gets no model, as the
    /// simulator.
    init?(locale: Locale, phrases: [String], recording: Recording?) async throws {
        guard let listener = await Listener(locale, live: recording == nil) else { return nil }
        let module = listener.module
        if let assets = try? await AssetInventory.assetInstallationRequest(supporting: [module]) {
            try await assets.downloadAndInstall()
        }
        guard
            let format = await SpeechAnalyzer.bestAvailableAudioFormat(compatibleWith: [module])
        else { return nil }
        let context = AnalysisContext()
        context.contextualStrings[.general] = phrases
        let analyzer = SpeechAnalyzer(modules: [module])
        try await analyzer.setContext(context)
        let converter = Converter(format)
        self.analyzer = analyzer
        self.converter = converter

        let (results, output) = AsyncThrowingStream<Hearing, any Error>.makeStream()
        self.results = results
        let (sound, input) = AsyncStream<AnalyzerInput>.makeStream()
        self.input = input
        if recording == nil { try await analyzer.start(inputSequence: sound) }
        work = Task {
            do {
                async let heard: Void = listener.report { output.yield($0) }
                if let recording {
                    let pieces = AsyncStream {
                        while let piece = await recording.next() {
                            if let piece = converter.convert(piece) { return piece }
                        }
                        return nil
                    }
                    _ = try await analyzer.analyzeSequence(pieces)
                    try await analyzer.finalizeAndFinishThroughEndOfInput()
                }
                try await heard
                output.finish()
            } catch { output.finish(throwing: error) }
        }
    }

    func append(_ buffer: AVAudioPCMBuffer) {
        if let piece = converter.convert(buffer) { input.yield(piece) }
    }

    func end() {
        input.finish()
        let analyzer = analyzer
        Task { try? await analyzer.finalizeAndFinishThroughEndOfInput() }
    }

    func cancel() {
        input.finish()
        work.cancel()
        let analyzer = analyzer
        Task { await analyzer.cancelAndFinishNow() }
    }
}

/// Brings sound into the one format the analyzer takes. Used by one thread at a time.
@available(iOS 26, *)
private final class Converter: @unchecked Sendable {
    private let format: AVAudioFormat
    private var converter: AVAudioConverter?

    init(_ format: AVAudioFormat) { self.format = format }

    func convert(_ buffer: AVAudioPCMBuffer) -> AnalyzerInput? {
        if buffer.format == format { return AnalyzerInput(buffer: buffer) }
        if converter == nil { converter = AVAudioConverter(from: buffer.format, to: format) }
        let ratio = format.sampleRate / buffer.format.sampleRate
        let room = AVAudioFrameCount((Double(buffer.frameLength) * ratio).rounded(.up)) + 16
        guard let converter, let copy = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: room)
        else { return nil }
        nonisolated(unsafe) var next: AVAudioPCMBuffer? = buffer
        converter.convert(to: copy, error: nil) { _, status in
            status.pointee = next == nil ? .noDataNow : .haveData
            defer { next = nil }
            return next
        }
        return copy.frameLength > 0 ? AnalyzerInput(buffer: copy) : nil
    }
}

/// One of the system's two transcribers: the better one where the device has it.
@available(iOS 26, *)
private enum Listener {
    case speech(SpeechTranscriber)
    case dictation(DictationTranscriber)

    /// `live` also reports what it may still correct.
    init?(_ locale: Locale, live: Bool) async {
        if SpeechTranscriber.isAvailable,
            let locale = await SpeechTranscriber.supportedLocale(equivalentTo: locale)
        {
            var preset = SpeechTranscriber.Preset.timeIndexedProgressiveTranscription
            if !live { preset.reportingOptions = [] }
            self = .speech(SpeechTranscriber(locale: locale, preset: preset))
        } else if let locale = await DictationTranscriber.supportedLocale(equivalentTo: locale) {
            var preset = DictationTranscriber.Preset.progressiveLongDictation
            preset.attributeOptions.insert(.audioTimeRange)
            if !live { preset.reportingOptions = [] }
            self = .dictation(DictationTranscriber(locale: locale, preset: preset))
        } else {
            return nil
        }
    }

    var module: any SpeechModule {
        switch self {
        case .speech(let transcriber): transcriber
        case .dictation(let transcriber): transcriber
        }
    }

    /// Reports all text after each result, until the sound ends.
    func report(_ report: (Hearing) -> Void) async throws {
        var settled = Hearing(text: "")
        func add(_ text: AttributedString, isFinal: Bool) {
            var all = settled
            all.text += String(text.characters)
            all.words += text.runs.compactMap { run in
                run.audioTimeRange.map {
                    TimedText(
                        text: String(text[run.range].characters), startMs: $0.start.seconds * 1000,
                        endMs: $0.end.seconds * 1000)
                }
            }
            if isFinal { settled = all }
            report(all)
        }
        switch self {
        case .speech(let transcriber):
            for try await result in transcriber.results {
                add(result.text, isFinal: result.isFinal)
            }
        case .dictation(let transcriber):
            for try await result in transcriber.results {
                add(result.text, isFinal: result.isFinal)
            }
        }
    }
}
