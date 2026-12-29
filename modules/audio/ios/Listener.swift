#if os(iOS)
    import AVFoundation
    import CrosstiveRuntime

    /// Reads the microphone without a file.
    final class Listener: @unchecked Sendable {
        private let session: Session
        private let engine = AVAudioEngine()
        private let format: AVAudioFormat
        private let heard: Broadcast<HeardSound>
        private let lock = NSLock()
        private var observer: NSObjectProtocol?
        private var isEnded = false

        init(
            _ options: ListeningOptions?, session: Session, heard: Broadcast<HeardSound>,
            interrupted: @escaping @Sendable (String) -> Void
        ) throws(AudioError) {
            self.session = session
            self.heard = heard
            let rate = Double(options?.sampleRate ?? 16_000)
            guard rate >= 8_000, rate <= 48_000,
                let format = AVAudioFormat(
                    commonFormat: .pcmFormatInt16, sampleRate: rate, channels: 1,
                    interleaved: true)
            else { throw .invalidInput(message: "`sampleRate` must be from 8000 to 48000.") }
            self.format = format
            try session.openMicrophone(options?.microphone, for: self)
            do {
                try start()
            } catch {
                stop()
                throw .failed(message: error.localizedDescription)
            }
            // Another microphone was plugged in or taken out, and the engine stopped.
            observer = NotificationCenter.default.addObserver(
                forName: .AVAudioEngineConfigurationChange, object: engine, queue: nil
            ) { [weak self] _ in
                // The engine may not be changed while it tells this.
                Task { self?.restart(interrupted) }
            }
        }

        private func start() throws {
            let input = engine.inputNode
            let source = input.outputFormat(forBus: 0)
            guard source.sampleRate > 0, source.channelCount > 0,
                let converter = AVAudioConverter(from: source, to: format)
            else { throw CocoaError(.featureUnsupported) }
            let feed = Feed(converter, format)
            // A tenth of a second.
            let size = AVAudioFrameCount(source.sampleRate / 10)
            let heard = heard
            #if compiler(>=6.4)
                if #available(iOS 27.0, *) {
                    try input.installAudioTap(onBus: 0, bufferSize: size, format: source) {
                        buffer, _ in
                        if let sound = feed.convert(AVAudioPCMBuffer(copying: buffer)) {
                            heard.send(sound)
                        }
                    }
                } else {
                    input.installTap(onBus: 0, bufferSize: size, format: source) { buffer, _ in
                        if let sound = feed.convert(buffer) { heard.send(sound) }
                    }
                }
            #else
                input.installTap(onBus: 0, bufferSize: size, format: source) { buffer, _ in
                    if let sound = feed.convert(buffer) { heard.send(sound) }
                }
            #endif
            engine.prepare()
            try engine.start()
        }

        private func restart(_ interrupted: @Sendable (String) -> Void) {
            let failure: String? = lock.withLock {
                guard !isEnded else { return nil }
                engine.inputNode.removeTap(onBus: 0)
                engine.stop()
                do {
                    try start()
                    return nil
                } catch {
                    return error.localizedDescription
                }
            }
            if let failure { interrupted(failure) }
        }

        func stop() {
            lock.withLock {
                guard !isEnded else { return }
                isEnded = true
                observer.map(NotificationCenter.default.removeObserver)
                engine.inputNode.removeTap(onBus: 0)
                engine.stop()
            }
            session.closeMicrophone(for: self)
        }
    }

    /// Turns what the microphone gives into the samples that the app asked for. The engine calls
    /// it on one thread.
    private final class Feed: @unchecked Sendable {
        private let converter: AVAudioConverter
        private let format: AVAudioFormat

        init(_ converter: AVAudioConverter, _ format: AVAudioFormat) {
            self.converter = converter
            self.format = format
        }

        func convert(_ buffer: AVAudioPCMBuffer) -> HeardSound? {
            let ratio = format.sampleRate / buffer.format.sampleRate
            let room = AVAudioFrameCount((Double(buffer.frameLength) * ratio).rounded(.up)) + 16
            guard let copy = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: room) else {
                return nil
            }
            nonisolated(unsafe) var next: AVAudioPCMBuffer? = buffer
            converter.convert(to: copy, error: nil) { _, status in
                status.pointee = next == nil ? .noDataNow : .haveData
                defer { next = nil }
                return next
            }
            guard copy.frameLength > 0, let samples = copy.int16ChannelData?[0] else { return nil }
            let all = UnsafeBufferPointer(start: samples, count: Int(copy.frameLength))
            let power = all.reduce(0.0) { $0 + Double($1) * Double($1) } / Double(all.count)
            // A full-scale tone is 1.
            let level = min(power.squareRoot() / 32_768 * 2.0.squareRoot(), 1)
            return HeardSound(
                samples: Data(buffer: all), sampleRate: UInt32(format.sampleRate),
                level: Float(level))
        }
    }
#endif
