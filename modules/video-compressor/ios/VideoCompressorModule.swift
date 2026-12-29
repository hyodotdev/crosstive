import AVFoundation
import CrosstiveRuntime
import Foundation
import UIKit

/// The Swift implementation of the VideoCompressor module.
final class VideoCompressorModule: VideoCompressorSpec {
    private let lock = NSLock()
    /// The compression that runs.
    private var job: Job?
    private let progressEvents = Broadcast<CompressProgress>()

    /// One compression: `cancel` and the progress ticker reach it from other threads.
    private final class Job: @unchecked Sendable {
        private let lock = NSLock()
        private var reason: VideoCompressorError?
        private var done = 0.0

        /// Why it has to stop.
        var stopped: VideoCompressorError? { lock.withLock { reason } }
        var fraction: Double { lock.withLock { done } }

        func stop(_ why: VideoCompressorError) { lock.withLock { reason = reason ?? why } }
        func advance(to fraction: Double) { lock.withLock { done = max(done, fraction) } }
    }

    /// The time the app gets in the background. The system ends an app that keeps it for longer.
    @MainActor
    private final class BackgroundTime {
        private var id = UIBackgroundTaskIdentifier.invalid

        init(isOver: @escaping @Sendable () -> Void) {
            id = UIApplication.shared.beginBackgroundTask { [self] in
                isOver()
                end()
            }
        }

        func end() {
            guard id != .invalid else { return }
            UIApplication.shared.endBackgroundTask(id)
            id = .invalid
        }
    }

    /// A video file and what its first video track says.
    private struct Source {
        /// As the app wrote it, so that it can tell whether the file is the same.
        let uri: String
        let url: URL
        let asset: AVURLAsset
        let video: AVAssetTrack
        /// Size as stored, before the track is turned upright.
        let stored: CGSize
        let transform: CGAffineTransform
        let seconds: Double
        let bytes: Double

        var metadata: VideoMetadata {
            let shown = CGRect(origin: .zero, size: stored).applying(transform)
            return VideoMetadata(
                uri: uri,
                width: UInt32(abs(shown.width).rounded()),
                height: UInt32(abs(shown.height).rounded()),
                durationMs: seconds * 1000,
                size: bytes)
        }
    }

    /// The stored size and video bit rate a compression writes.
    private struct Target {
        let width: Int
        let height: Int
        let bitrate: Int
    }

    /// A reader output and the writer input its samples go to, not yet attached.
    private typealias Track = (output: AVAssetReaderOutput, input: AVAssetWriterInput)

    init() {}

    func metadata(uri: String) async throws(VideoCompressorError) -> VideoMetadata {
        try await open(uri).metadata
    }

    func compress(uri: String, options: CompressOptions) async throws(VideoCompressorError)
        -> VideoMetadata
    {
        let job = Job()
        let free = lock.withLock {
            guard self.job == nil else { return false }
            self.job = job
            return true
        }
        guard free else { throw .busy }
        defer { lock.withLock { self.job = nil } }

        let source = try await open(uri)
        if case .cancelled? = job.stopped { throw .cancelled }
        if let limit = options.skipBelowBytes, source.bytes < limit { return source.metadata }
        guard let target = target(for: source, options) else { return source.metadata }
        let file = try outputFile()
        let ticker = Task { [progressEvents] in
            while !Task.isCancelled {
                try? await Task.sleep(nanoseconds: 250_000_000)
                guard !Task.isCancelled else { return }
                progressEvents.send(CompressProgress(progress: job.fraction))
            }
        }
        var problem: VideoCompressorError?
        // The system fails a writer whose app is in the background without asking for time.
        let time = await BackgroundTime {
            job.stop(.failed(message: "The app was in the background for too long."))
        }
        do throws(VideoCompressorError) {
            try await encode(source, to: file, target, job)
        } catch {
            problem = error
        }
        await time.end()
        ticker.cancel()
        await ticker.value
        if problem == nil { progressEvents.send(CompressProgress(progress: 1)) }
        await progressEvents.delivered()
        if let problem {
            try? FileManager.default.removeItem(at: file)
            throw problem
        }
        return try await open(file.absoluteString).metadata
    }

    func cancel() {
        lock.withLock { job }?.stop(.cancelled)
    }

    func progressed() -> AsyncStream<CompressProgress> {
        progressEvents.stream()
    }

    func javaScriptStopped() {
        // Only the JavaScript that is gone waited for the file.
        cancel()
    }

    private func open(_ uri: String) async throws(VideoCompressorError) -> Source {
        guard let url = URL(string: uri), url.isFileURL,
            let bytes = try? url.resourceValues(forKeys: [.fileSizeKey]).fileSize
        else { throw .unreadable }
        let asset = AVURLAsset(url: url)
        do {
            guard let video = try await asset.loadTracks(withMediaType: .video).first else {
                throw VideoCompressorError.unreadable
            }
            let (stored, transform) = try await video.load(.naturalSize, .preferredTransform)
            let seconds = try await asset.load(.duration).seconds
            guard stored.width >= 1, stored.height >= 1, seconds.isFinite, seconds > 0 else {
                throw VideoCompressorError.unreadable
            }
            return Source(
                uri: uri, url: url, asset: asset, video: video, stored: stored,
                transform: transform, seconds: seconds, bytes: Double(bytes))
        } catch {
            throw .unreadable
        }
    }

    /// What to encode the source as; `nil` when encoding would not make it smaller.
    private func target(for source: Source, _ options: CompressOptions) -> Target? {
        let longest = max(source.stored.width, source.stored.height)
        let scale = min(1, Double(max(options.maxSize ?? 1280, 2)) / longest)
        // Encoders take even sizes only.
        let width = max(2, Int((source.stored.width * scale / 2).rounded()) * 2)
        let height = max(2, Int((source.stored.height * scale / 2).rounded()) * 2)
        // A tenth of a bit for each pixel of 30 frames a second: 2.8 Mbit/s at 1280 × 720.
        let wanted = options.bitrate.map(Double.init) ?? 0.1 * Double(width * height) * 30
        let present = source.bytes * 8 / source.seconds
        if scale == 1, present <= wanted { return nil }
        return Target(width: width, height: height, bitrate: max(1, Int(min(wanted, present))))
    }

    private func outputFile() throws(VideoCompressorError) -> URL {
        let directory = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("crosstive-video-compressor")
        do {
            try FileManager.default.createDirectory(
                at: directory, withIntermediateDirectories: true)
        } catch {
            throw .failed(message: error.localizedDescription)
        }
        return directory.appendingPathComponent("\(UUID().uuidString).mp4")
    }

    private func encode(_ source: Source, to file: URL, _ target: Target, _ job: Job)
        async
        throws(VideoCompressorError)
    {
        let reader: AVAssetReader
        let writer: AVAssetWriter
        do {
            reader = try AVAssetReader(asset: source.asset)
            writer = try AVAssetWriter(outputURL: file, fileType: .mp4)
        } catch {
            throw .failed(message: error.localizedDescription)
        }
        writer.shouldOptimizeForNetworkUse = true

        var tracks = [try video(of: source, target, writer)]
        if let sound = try await audio(of: source, writer) { tracks.append(sound) }
        guard tracks.allSatisfy({ reader.canAdd($0.output) && writer.canAdd($0.input) }) else {
            throw .failed(message: "This device cannot read or write the video.")
        }

        if #available(iOS 26.0, tvOS 26.0, *) {
            try await copy(tracks, from: reader, to: writer, job, seconds: source.seconds)
        } else {
            try await legacyCopy(tracks, from: reader, to: writer, job, seconds: source.seconds)
        }

        guard job.stopped == nil, reader.status == .completed, writer.status == .writing else {
            reader.cancelReading()
            writer.cancelWriting()
            throw job.stopped ?? failure(reader, writer)
        }
        await writer.finishWriting()
        if case .cancelled? = job.stopped { throw .cancelled }
        guard writer.status == .completed else { throw failure(reader, writer) }
    }

    /// Decodes the pictures as stored and encodes them as H.264 at the target size.
    private func video(of source: Source, _ target: Target, _ writer: AVAssetWriter)
        throws(VideoCompressorError) -> Track
    {
        let output = AVAssetReaderTrackOutput(
            track: source.video,
            outputSettings: [
                kCVPixelBufferPixelFormatTypeKey as String:
                    kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange,
                // H.264 here holds no HDR, so an HDR video is converted to standard colors.
                AVVideoColorPropertiesKey: [
                    AVVideoColorPrimariesKey: AVVideoColorPrimaries_ITU_R_709_2,
                    AVVideoTransferFunctionKey: AVVideoTransferFunction_ITU_R_709_2,
                    AVVideoYCbCrMatrixKey: AVVideoYCbCrMatrix_ITU_R_709_2,
                ],
            ])
        let settings: [String: Any] = [
            AVVideoCodecKey: AVVideoCodecType.h264,
            AVVideoWidthKey: target.width,
            AVVideoHeightKey: target.height,
            AVVideoCompressionPropertiesKey: [
                AVVideoAverageBitRateKey: target.bitrate,
                AVVideoProfileLevelKey: AVVideoProfileLevelH264HighAutoLevel,
            ],
        ]
        guard writer.canApply(outputSettings: settings, forMediaType: .video) else {
            throw .failed(message: "This device cannot encode the video at this size.")
        }
        let input = AVAssetWriterInput(mediaType: .video, outputSettings: settings)
        // The pictures stay as stored; the file says how to turn them, as the source does.
        input.transform = source.transform
        return (output, input)
    }

    /// Decodes the first sound track and encodes it as AAC. `nil` for a silent video.
    private func audio(of source: Source, _ writer: AVAssetWriter)
        async throws(VideoCompressorError) -> Track?
    {
        guard let track = try? await source.asset.loadTracks(withMediaType: .audio).first,
            let format = try? await track.load(.formatDescriptions).first?
                .audioStreamBasicDescription
        else { return nil }
        // AAC here holds one or two channels at up to 48 kHz.
        let channels = min(max(Int(format.mChannelsPerFrame), 1), 2)
        let rate = (8_000...48_000).contains(format.mSampleRate) ? format.mSampleRate : 44_100
        let output = AVAssetReaderTrackOutput(
            track: track,
            outputSettings: [
                AVFormatIDKey: kAudioFormatLinearPCM,
                AVNumberOfChannelsKey: channels,
            ])
        let settings: [String: Any] = [
            AVFormatIDKey: kAudioFormatMPEG4AAC,
            AVNumberOfChannelsKey: channels,
            AVSampleRateKey: rate,
        ]
        guard writer.canApply(outputSettings: settings, forMediaType: .audio) else {
            throw .failed(message: "This device cannot encode the sound.")
        }
        return (output, AVAssetWriterInput(mediaType: .audio, outputSettings: settings))
    }

    // The two copies differ only in the API that moves samples. Each returns when a track
    // ends, the writer fails, or the job is cancelled; `encode` then reads the statuses.

    @available(iOS 26.0, tvOS 26.0, *)
    private func copy(
        _ tracks: [Track], from reader: AVAssetReader, to writer: AVAssetWriter, _ job: Job,
        seconds: Double
    ) async throws(VideoCompressorError) {
        typealias Sample = CMReadySampleBuffer<CMSampleBuffer.DynamicContent>
        final class Lane {
            let provider: AVAssetReaderOutput.Provider<Sample>
            let receiver: AVAssetWriterInput.SampleBufferReceiver
            let isVideo: Bool
            /// A sample the writer was not ready for, which goes first next time.
            var held: Sample?

            init(_ track: Track, _ reader: AVAssetReader, _ writer: AVAssetWriter) {
                provider = reader.outputProvider(for: track.output)
                receiver = writer.inputReceiver(for: track.input)
                isVideo = track.input.mediaType == .video
            }
        }
        var open = tracks.map { Lane($0, reader, writer) }
        do {
            try reader.start()
        } catch {
            throw .failed(message: error.localizedDescription)
        }
        do {
            try writer.start()
        } catch {
            reader.cancelReading()
            throw .failed(message: error.localizedDescription)
        }
        writer.startSession(atSourceTime: .zero)

        // A reader or writer that fails throws here and keeps the error for `failure`.
        do {
            while !open.isEmpty, job.stopped == nil, writer.status == .writing {
                var idle = true
                for lane in open {
                    let next: Sample?
                    if let held = lane.held {
                        next = held
                    } else {
                        next = try await lane.provider.next()
                    }
                    guard let sample = next else {
                        lane.receiver.finish()
                        open.removeAll { $0 === lane }
                        idle = false
                        continue
                    }
                    guard try lane.receiver.appendImmediately(sample) else {
                        lane.held = sample
                        continue
                    }
                    lane.held = nil
                    idle = false
                    if lane.isVideo {
                        job.advance(to: min(sample.presentationTimeStamp.seconds / seconds, 1))
                    }
                }
                // The writer takes more once it has encoded what it holds.
                if idle { try? await Task.sleep(nanoseconds: 2_000_000) }
            }
        } catch {}
    }

    /// The copy before iOS 26, which has no providers or receivers.
    @available(iOS, deprecated: 26.0, message: "Use copy(_:from:to:_:seconds:)")
    @available(tvOS, deprecated: 26.0, message: "Use copy(_:from:to:_:seconds:)")
    private func legacyCopy(
        _ tracks: [Track], from reader: AVAssetReader, to writer: AVAssetWriter, _ job: Job,
        seconds: Double
    ) async throws(VideoCompressorError) {
        for track in tracks {
            // The samples go straight to the writer, which does not change them.
            track.output.alwaysCopiesSampleData = false
            reader.add(track.output)
            writer.add(track.input)
        }
        guard reader.startReading() else { throw failure(reader, writer) }
        guard writer.startWriting() else {
            reader.cancelReading()
            throw failure(reader, writer)
        }
        writer.startSession(atSourceTime: .zero)

        var open = tracks
        while !open.isEmpty, job.stopped == nil, writer.status == .writing {
            var idle = true
            for track in open where track.input.isReadyForMoreMediaData {
                idle = false
                guard let sample = track.output.copyNextSampleBuffer() else {
                    track.input.markAsFinished()
                    open.removeAll { $0.input === track.input }
                    continue
                }
                guard track.input.append(sample) else { return }
                if track.input.mediaType == .video {
                    job.advance(to: min(sample.presentationTimeStamp.seconds / seconds, 1))
                }
            }
            // The writer takes more once it has encoded what it holds.
            if idle { try? await Task.sleep(nanoseconds: 2_000_000) }
        }
    }

    private func failure(_ reader: AVAssetReader, _ writer: AVAssetWriter) -> VideoCompressorError {
        .failed(
            message: (reader.error ?? writer.error)?.localizedDescription
                ?? "The encoder stopped.")
    }
}
