import AVFoundation
import Foundation

/// The Swift implementation of the Speech module, on iOS and tvOS.
final class SpeechModule: SpeechSpec {
    init() {}

    func speak(text: String, options: SpeechOptions) async throws(SpeechError) -> String {
        try Request.check(text: text, options: options)
        return try await Reader.shared.speak(text: text, options: options)
    }

    func stop() async {
        await Reader.shared.stop()
    }

    func pause() async -> Bool {
        await Reader.shared.pause()
    }

    func resume() async -> Bool {
        await Reader.shared.resume()
    }

    func speaking() async -> Bool {
        await Reader.shared.isSpeaking
    }

    func voices() async -> [Voice] {
        AVSpeechSynthesisVoice.speechVoices()
            .map { voice in
                Voice(
                    id: voice.identifier,
                    name: voice.name,
                    language: voice.language,
                    quality: Request.quality(of: voice),
                    needsNetwork: false
                )
            }
            .sorted { ($0.language, $0.name) < ($1.language, $1.name) }
    }

    func started() -> AsyncStream<Utterance> { Events.started.stream() }

    func wordReached() -> AsyncStream<SpokenWord> { Events.wordReached.stream() }

    func finished() -> AsyncStream<Utterance> { Events.finished.stream() }

    func stopped() -> AsyncStream<Utterance> { Events.stopped.stream() }

    func failed() -> AsyncStream<SpeechFailure> { Events.failed.stream() }

    func javaScriptStopped() {
        DispatchQueue.main.async {
            MainActor.assumeIsolated { Reader.existing?.stop() }
        }
    }
}

/// The events, shared by the module and the reader.
private enum Events {
    static let started = Broadcast<Utterance>()
    static let wordReached = Broadcast<SpokenWord>()
    static let finished = Broadcast<Utterance>()
    static let stopped = Broadcast<Utterance>()
    static let failed = Broadcast<SpeechFailure>()
}

/// What every platform checks before a text is queued, and how options become AVFoundation's.
private enum Request {
    static func check(text: String, options: SpeechOptions) throws(SpeechError) {
        if text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            throw .invalidInput(message: "`text` has nothing to read.")
        }
        try range("rate", options.rate, 0.1...4)
        try range("pitch", options.pitch, 0.5...2)
        try range("volume", options.volume, 0...1)
    }

    private static func range(_ name: String, _ value: Double?, _ allowed: ClosedRange<Double>)
        throws(SpeechError)
    {
        guard let value, !allowed.contains(value) else { return }
        throw .invalidInput(
            message:
                "`\(name)` must be from \(allowed.lowerBound) to \(allowed.upperBound), not \(value)."
        )
    }

    /// The voice the options name, or `nil` for the system's voice of the device's language.
    static func voice(for options: SpeechOptions) throws(SpeechError) -> AVSpeechSynthesisVoice? {
        if let id = options.voice {
            guard let voice = AVSpeechSynthesisVoice(identifier: id) else { throw .voiceNotFound }
            return voice
        }
        guard let language = options.language else { return nil }
        guard let voice = AVSpeechSynthesisVoice(language: language) else { throw .voiceNotFound }
        return voice
    }

    /// AVFoundation's rate runs from a minimum through a default (normal speed) to a maximum,
    /// not in proportion to speed. `0.1...1` spreads evenly over minimum to default, and
    /// `1...4` over default to maximum, so `4` is the fastest the voice reads.
    static func rate(_ multiplier: Double) -> Float {
        let low = AVSpeechUtteranceMinimumSpeechRate
        let normal = AVSpeechUtteranceDefaultSpeechRate
        let high = AVSpeechUtteranceMaximumSpeechRate
        let value = Float(multiplier)
        let rate =
            value <= 1 ? low + (normal - low) * value : normal + (high - normal) * (value - 1) / 3
        return min(max(rate, low), high)
    }

    static func quality(of voice: AVSpeechSynthesisVoice) -> VoiceQuality {
        if #available(iOS 16.0, tvOS 16.0, *), voice.quality == .premium { return .premium }
        return voice.quality == .enhanced ? .enhanced : .default
    }
}

/// Owns the one synthesizer and the texts it has not finished, in the order they were given.
@MainActor
private final class Reader: NSObject, AVSpeechSynthesizerDelegate {
    private static var created: Reader?

    /// The reader, created on first use.
    static var shared: Reader {
        if let created { return created }
        let reader = Reader()
        created = reader
        return reader
    }

    /// The reader, when anything created it.
    static var existing: Reader? { created }

    private struct Entry {
        let id: String
        let utterance: AVSpeechUtterance
    }

    private var synthesizer = AVSpeechSynthesizer()
    private var queue: [Entry] = []
    /// Texts that were dropped, kept alive until a later one starts: a late callback names an
    /// utterance by address, and a new utterance must not take that address meanwhile.
    private var dropped: [AVSpeechUtterance] = []
    private var paused = false
    private var resetObserver: NSObjectProtocol?

    override private init() {
        super.init()
        prepare(synthesizer)
        // After the system's audio services restart, a synthesizer never finishes what it had.
        resetObserver = NotificationCenter.default.addObserver(
            forName: AVAudioSession.mediaServicesWereResetNotification, object: nil, queue: .main
        ) { [weak self] _ in
            MainActor.assumeIsolated { self?.restart() }
        }
    }

    /// A session of its own mixes with other audio and lowers it while reading, and leaves the
    /// app's session, which other modules set up for playing and recording, untouched.
    private func prepare(_ synthesizer: AVSpeechSynthesizer) {
        synthesizer.usesApplicationAudioSession = false
        synthesizer.delegate = self
    }

    var isSpeaking: Bool { !queue.isEmpty }

    func speak(text: String, options: SpeechOptions) throws(SpeechError) -> String {
        let utterance = AVSpeechUtterance(string: text)
        utterance.voice = try Request.voice(for: options)
        utterance.rate = Request.rate(options.rate ?? 1)
        utterance.pitchMultiplier = Float(options.pitch ?? 1)
        utterance.volume = Float(options.volume ?? 1)
        if options.interrupt == true { stop() }
        let id = UUID().uuidString.lowercased()
        queue.append(Entry(id: id, utterance: utterance))
        synthesizer.speak(utterance)
        return id
    }

    func stop() {
        let gone = drop()
        synthesizer.stopSpeaking(at: .immediate)
        for entry in gone { Events.stopped.yield(Utterance(id: entry.id)) }
    }

    func pause() -> Bool {
        guard !queue.isEmpty else { return false }
        paused = synthesizer.pauseSpeaking(at: .immediate) || synthesizer.isPaused
        return paused
    }

    func resume() -> Bool {
        guard paused else { return false }
        paused = false
        return synthesizer.continueSpeaking()
    }

    private func drop() -> [Entry] {
        let gone = queue
        queue = []
        paused = false
        dropped += gone.map(\.utterance)
        return gone
    }

    private func restart() {
        let gone = drop()
        synthesizer.delegate = nil
        synthesizer = AVSpeechSynthesizer()
        prepare(synthesizer)
        dropped = []
        for entry in gone {
            Events.failed.yield(
                SpeechFailure(id: entry.id, message: "The system's audio services restarted."))
        }
    }

    private func index(of utterance: ObjectIdentifier) -> Int? {
        queue.firstIndex { ObjectIdentifier($0.utterance) == utterance }
    }

    private func didStart(_ utterance: ObjectIdentifier) {
        guard let index = index(of: utterance) else { return }
        // Callbacks arrive in order, so none can name a dropped text any more.
        dropped = []
        Events.started.yield(Utterance(id: queue[index].id))
    }

    private func didEnd(_ utterance: ObjectIdentifier, finished: Bool) {
        guard let index = index(of: utterance) else { return }
        let id = queue.remove(at: index).id
        if queue.isEmpty { paused = false }
        if finished {
            Events.finished.yield(Utterance(id: id))
        } else {
            Events.stopped.yield(Utterance(id: id))
        }
    }

    private func didHold(_ utterance: ObjectIdentifier, held: Bool) {
        // A call or Siri may pause reading without `pause`; `resume` then continues it.
        guard index(of: utterance) != nil else { return }
        paused = held
    }

    private func willSpeak(_ utterance: ObjectIdentifier, start: Int, length: Int) {
        guard let index = index(of: utterance), start >= 0, length > 0 else { return }
        Events.wordReached.yield(
            SpokenWord(id: queue[index].id, start: UInt32(start), length: UInt32(length)))
    }

    /// The synthesizer may call its delegate on any thread; the main queue keeps the order.
    private nonisolated func onMain(_ work: @escaping @MainActor (Reader) -> Void) {
        DispatchQueue.main.async { [self] in
            MainActor.assumeIsolated { work(self) }
        }
    }

    nonisolated func speechSynthesizer(
        _: AVSpeechSynthesizer, didStart utterance: AVSpeechUtterance
    ) {
        let key = ObjectIdentifier(utterance)
        onMain { $0.didStart(key) }
    }

    nonisolated func speechSynthesizer(
        _: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance
    ) {
        let key = ObjectIdentifier(utterance)
        onMain { $0.didEnd(key, finished: true) }
    }

    nonisolated func speechSynthesizer(
        _: AVSpeechSynthesizer, didCancel utterance: AVSpeechUtterance
    ) {
        let key = ObjectIdentifier(utterance)
        onMain { $0.didEnd(key, finished: false) }
    }

    nonisolated func speechSynthesizer(
        _: AVSpeechSynthesizer, didPause utterance: AVSpeechUtterance
    ) {
        let key = ObjectIdentifier(utterance)
        onMain { $0.didHold(key, held: true) }
    }

    nonisolated func speechSynthesizer(
        _: AVSpeechSynthesizer, didContinue utterance: AVSpeechUtterance
    ) {
        let key = ObjectIdentifier(utterance)
        onMain { $0.didHold(key, held: false) }
    }

    // The range counts UTF-16 units of the text, as JavaScript does.
    nonisolated func speechSynthesizer(
        _: AVSpeechSynthesizer, willSpeakRangeOfSpeechString characterRange: NSRange,
        utterance: AVSpeechUtterance
    ) {
        let key = ObjectIdentifier(utterance)
        let (start, length) = (characterRange.location, characterRange.length)
        guard start != NSNotFound else { return }
        onMain { $0.willSpeak(key, start: start, length: length) }
    }
}

/// Sends each value to every stream that is open.
private final class Broadcast<Value: Sendable>: @unchecked Sendable {
    private let lock = NSLock()
    private var continuations: [UUID: AsyncStream<Value>.Continuation] = [:]

    func stream() -> AsyncStream<Value> {
        AsyncStream { continuation in
            let id = UUID()
            lock.withLock { continuations[id] = continuation }
            continuation.onTermination = { [weak self] _ in
                self?.lock.withLock { _ = self?.continuations.removeValue(forKey: id) }
            }
        }
    }

    func yield(_ value: Value) {
        for continuation in lock.withLock({ Array(continuations.values) }) {
            continuation.yield(value)
        }
    }
}
