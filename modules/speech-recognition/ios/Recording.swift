import AVFoundation

/// The sound of a file, also of a video, read piece by piece.
struct Recording: Sendable {
    /// The next piece, or `nil` at the end.
    let next: @Sendable () async -> AVAudioPCMBuffer?

    /// Throws `fileUnreadable` for a file that is missing or holds no sound.
    init(_ url: URL) async throws(SpeechRecognitionError) {
        let asset = AVURLAsset(url: url)
        // What recognizers work with; a higher rate adds nothing to speech.
        guard url.isFileURL,
            let format = AVAudioFormat(standardFormatWithSampleRate: 16_000, channels: 1),
            let track = try? await asset.loadTracks(withMediaType: .audio).first,
            let reader = try? AVAssetReader(asset: asset)
        else { throw .fileUnreadable }
        let output = AVAssetReaderTrackOutput(track: track, outputSettings: format.settings)
        let next: (() async -> AVAudioPCMBuffer?)?
        if #available(iOS 26, *) {
            next = Self.start(reader, output, format)
        } else {
            next = Self.legacyStart(reader, output, format)
        }
        guard let next else { throw .fileUnreadable }
        // One task reads at a time.
        nonisolated(unsafe) let read = next
        self.next = { await read() }
    }

    @available(iOS 26, *)
    private static func start(
        _ reader: AVAssetReader, _ output: AVAssetReaderTrackOutput, _ format: AVAudioFormat
    ) -> (() async -> AVAudioPCMBuffer?)? {
        let provider = reader.outputProvider(for: output)
        guard (try? reader.start()) != nil else { return nil }
        return {
            while let sample = try? await provider.next() {
                // The piece is a copy, which nothing else holds.
                nonisolated(unsafe) var piece: AVAudioPCMBuffer?
                sample.withUnsafeSampleBuffer { piece = Self.piece(of: $0, format) }
                if let piece { return piece }
            }
            return nil
        }
    }

    @available(iOS, deprecated: 26, message: "Use start(_:_:_:)")
    private static func legacyStart(
        _ reader: AVAssetReader, _ output: AVAssetReaderTrackOutput, _ format: AVAudioFormat
    ) -> (() async -> AVAudioPCMBuffer?)? {
        reader.add(output)
        guard reader.startReading() else { return nil }
        return {
            while let sample = output.copyNextSampleBuffer() {
                if let piece = piece(of: sample, format) { return piece }
            }
            return nil
        }
    }

    private static func piece(
        of sample: CMSampleBuffer, _ format: AVAudioFormat
    ) -> AVAudioPCMBuffer? {
        let frames = CMSampleBufferGetNumSamples(sample)
        guard frames > 0,
            let piece = AVAudioPCMBuffer(
                pcmFormat: format, frameCapacity: AVAudioFrameCount(frames))
        else { return nil }
        piece.frameLength = AVAudioFrameCount(frames)
        let status = CMSampleBufferCopyPCMDataIntoAudioBufferList(
            sample, at: 0, frameCount: Int32(frames), into: piece.mutableAudioBufferList)
        return status == noErr ? piece : nil
    }
}
