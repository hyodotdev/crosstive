import AVFoundation
import CrosstiveRuntime

/// A loaded sound: its tracks, and a player that holds the one that plays and the one after it,
/// so that they follow without a gap.
final class LoadedSound: @unchecked Sendable {
    let id: UInt32
    private let player: AVQueuePlayer
    private let changed: @Sendable (PlaybackStatus, _ isTick: Bool) -> Void
    private let failed: @Sendable (PlaybackFailure) -> Void

    /// Guards everything below. The player may call back while it is held.
    private let lock = NSRecursiveLock()
    private(set) var tracks: [Track]
    private var index: Int
    private var item: AVPlayerItem
    private var asset: AVURLAsset
    private var following: (item: AVPlayerItem, asset: AVURLAsset, index: Int)?
    /// The app or the user started the sound. The player follows on the main thread.
    private var isPlaying = false
    private var pendingCommands = 0
    private var rate: Float = 1
    private var repeats = Repeat.off
    private var finished = false
    /// Where a seek that has not landed yet is going.
    private var target: Double?
    /// Why the track cannot play.
    private var failure: String?
    /// A call paused the sound, which goes on after it.
    private var isInterrupted = false
    private var last: PlaybackStatus?
    /// Tells what changed, in order and without the lock: who hears it asks this sound and others.
    private let reports = DispatchQueue(label: "crosstive.audio.reports")
    private var itemObservers: [NSObjectProtocol] = []
    private var observations: [NSKeyValueObservation] = []
    private var itemObservation: NSKeyValueObservation?
    private var ticks: Any?
    private var interruption: NSObjectProtocol?

    init(
        id: UInt32, tracks: [Track], first: AVURLAsset,
        changed: @escaping @Sendable (PlaybackStatus, _ isTick: Bool) -> Void,
        failed: @escaping @Sendable (PlaybackFailure) -> Void
    ) {
        self.id = id
        self.tracks = tracks
        self.changed = changed
        self.failed = failed
        index = 0
        asset = first
        item = AVPlayerItem(asset: first)
        player = AVQueuePlayer(items: [item])
        lock.withLock {
            watchItem()
            enqueue()
        }
        observations = [
            player.observe(\.currentItem) { [weak self] player, _ in
                self?.moved(to: player.currentItem)
            },
            player.observe(\.timeControlStatus) { [weak self] _, _ in self?.follow() },
        ]
        interruption = NotificationCenter.default.addObserver(
            forName: AVPlayer.rateDidChangeNotification, object: player, queue: nil
        ) { [weak self] notification in
            let isInterruption = notification.userInfo?.values.contains {
                $0 as? AVPlayer.RateDidChangeReason == .audioSessionInterrupted
            }
            guard let self, isInterruption == true else { return }
            self.lock.withLock { self.isInterrupted = true }
        }
        lock.withLock { applyTicks() }
    }

    /// Ticks four times a second. The player counts the sound's own time, which passes at `rate`.
    private func applyTicks() {
        if let ticks { player.removeTimeObserver(ticks) }
        ticks = player.addPeriodicTimeObserver(
            forInterval: CMTime(seconds: 0.25 * Double(rate), preferredTimescale: 600), queue: .main
        ) { [weak self] _ in
            guard let self, self.player.timeControlStatus == .playing else { return }
            self.report(isTick: true)
        }
    }

    /// The first track, ready to play.
    static func open(_ uri: String) async throws(AudioError) -> (AVURLAsset, Double?) {
        guard let url = URL(string: uri), url.scheme != nil else {
            throw .unreadable(message: "\(uri) is not a URL.")
        }
        let asset = AVURLAsset(url: url)
        do {
            guard try await asset.load(.isPlayable) else {
                throw AudioError.unreadable(message: "\(uri) is not a sound this device plays.")
            }
            let duration = try await asset.load(.duration)
            return (asset, milliseconds(length(duration)))
        } catch let error as AudioError {
            throw error
        } catch {
            let message = error.localizedDescription
            throw isOffline(error) ? .network(message: message) : .unreadable(message: message)
        }
    }

    private static func isOffline(_ error: any Error) -> Bool {
        let error = error as NSError
        guard error.domain == NSURLErrorDomain else {
            return error.underlyingErrors.contains(where: isOffline)
        }
        return [
            .notConnectedToInternet, .networkConnectionLost, .timedOut, .cannotFindHost,
            .dnsLookupFailed, .cannotConnectToHost, .dataNotAllowed, .internationalRoamingOff,
        ].contains(URLError.Code(rawValue: error.code))
    }

    /// A live stream has no length.
    private static func length(_ time: CMTime) -> Double? {
        time.seconds.isFinite ? time.seconds : nil
    }

    private static func milliseconds(_ seconds: Double?) -> Double? {
        seconds.map { ($0 * 1000).rounded() }
    }

    var track: Track { lock.withLock { tracks[index] } }
    var hasNext: Bool { lock.withLock { nextIndex(isAsked: true) != nil } }
    var hasPrevious: Bool { lock.withLock { index > 0 || repeats == .all } }
    var speed: Float { lock.withLock { rate } }

    // MARK: The tracks

    /// What follows the track by itself, or when the user asks for the next one.
    private func nextIndex(isAsked: Bool = false) -> Int? {
        if repeats == .track, !isAsked { return index }
        if index + 1 < tracks.count { return index + 1 }
        return repeats == .all ? 0 : nil
    }

    /// Puts the next track behind the one that plays.
    private func enqueue() {
        if let following { player.remove(following.item) }
        following = nil
        if let next = nextIndex(), let url = URL(string: tracks[next].uri) {
            let asset = AVURLAsset(url: url)
            let item = AVPlayerItem(asset: asset)
            following = (item, asset, next)
            player.insert(item, after: self.item)
        }
        // The last item stays, for a seek back.
        player.actionAtItemEnd = following == nil ? .pause : .advance
    }

    /// The player went on to the next track.
    private func moved(to item: AVPlayerItem?) {
        lock.withLock {
            guard let following, item === following.item else { return }
            begin(following.item, following.asset, at: following.index)
        }
        report()
    }

    private func begin(_ item: AVPlayerItem, _ asset: AVURLAsset, at index: Int) {
        self.item = item
        self.asset = asset
        self.index = index
        following = nil
        finished = false
        target = nil
        failure = nil
        watchItem()
        enqueue()
    }

    private func watchItem() {
        let center = NotificationCenter.default
        itemObservers.forEach(center.removeObserver)
        itemObservers = [
            center.addObserver(
                forName: AVPlayerItem.didPlayToEndTimeNotification, object: item, queue: nil
            ) { [weak self] _ in
                guard let self else { return }
                self.lock.withLock { if self.following == nil { self.finished = true } }
                self.report()
            },
            center.addObserver(
                forName: AVPlayerItem.failedToPlayToEndTimeNotification, object: item, queue: nil
            ) { [weak self] notification in
                let key = AVPlayerItemFailedToPlayToEndTimeErrorKey
                self?.fail(notification.object, notification.userInfo?[key] as? Error)
            },
        ]
        itemObservation = item.observe(\.status, options: .initial) { [weak self] item, _ in
            if item.status == .failed { self?.fail(item, item.error) }
        }
    }

    /// Reports the first failure; the player may report one problem twice.
    private func fail(_ item: Any?, _ error: Error?) {
        let message = error?.localizedDescription ?? "The player stopped."
        let isFirst = lock.withLock {
            guard item as? AVPlayerItem === self.item, failure == nil else { return false }
            failure = message
            return true
        }
        guard isFirst else { return }
        halt()
        reports.async { [failed, id] in failed(PlaybackFailure(sound: id, message: message)) }
    }

    func skip(to track: UInt32) throws(AudioError) {
        lock.lock()
        defer { lock.unlock() }
        guard Int(track) < tracks.count, let url = URL(string: tracks[Int(track)].uri) else {
            throw .notFound
        }
        if let following { player.remove(following.item) }
        following = nil
        let asset = AVURLAsset(url: url)
        let item = AVPlayerItem(asset: asset)
        player.insert(item, after: self.item)
        begin(item, asset, at: Int(track))
        player.advanceToNextItem()
        report()
    }

    func skipToNext() {
        lock.withLock {
            if let next = nextIndex(isAsked: true) { try? skip(to: UInt32(next)) }
        }
    }

    /// Goes to the start of the track first, as every player does.
    func skipToPrevious() {
        lock.withLock {
            if status().positionMs > 3000 || !hasPrevious { return seek(to: 0) }
            try? skip(to: UInt32(index > 0 ? index - 1 : tracks.count - 1))
        }
    }

    func add(_ new: [Track], at position: UInt32?) throws(AudioError) {
        lock.lock()
        defer { lock.unlock() }
        let position = position.map(Int.init) ?? tracks.count
        guard position <= tracks.count else { throw .notFound }
        tracks.insert(contentsOf: new, at: position)
        if position <= index { index += new.count }
        // At its end the player would go to the new track at once.
        if !finished { enqueue() }
        report()
    }

    func remove(_ track: UInt32) throws(AudioError) {
        lock.lock()
        defer { lock.unlock() }
        let track = Int(track)
        guard track < tracks.count else { throw .notFound }
        guard tracks.count > 1 else { return }
        tracks.remove(at: track)
        if track == index { return try skip(to: UInt32(min(track, tracks.count - 1))) }
        if track < index { index -= 1 }
        if !finished { enqueue() }
        report()
    }

    // MARK: Playback

    func requirePlayable() throws(AudioError) {
        if let failure = lock.withLock({ failure }) { throw .failed(message: failure) }
    }

    func play() {
        lock.withLock {
            isInterrupted = false
            if finished {
                if index == 0 { seek(to: 0) } else { try? skip(to: 0) }
            }
            isPlaying = true
            setRate(rate)
        }
        report()
    }

    func pause() {
        lock.withLock { isInterrupted = false }
        halt()
    }

    /// The system ended the sound for a call.
    func interrupt() {
        lock.withLock {
            guard last?.playing == true else { return }
            isInterrupted = true
        }
        halt()
    }

    private func halt() {
        lock.withLock {
            isPlaying = false
            setRate(0)
        }
        report()
    }

    /// Starts the player, or pauses it with `0`.
    private func setRate(_ rate: Float) {
        pendingCommands += 1
        DispatchQueue.main.async { [self] in
            MainActor.assumeIsolated { player.rate = rate }
            lock.withLock { pendingCommands -= 1 }
            follow()
        }
    }

    /// The player paused or went on by itself, as when headphones are pulled out.
    private func follow() {
        lock.withLock {
            if pendingCommands == 0 { isPlaying = player.timeControlStatus != .paused }
        }
        report()
    }

    var waitsForCall: Bool { lock.withLock { isInterrupted } }

    func seek(to seconds: Double) {
        // The player raises an exception for a time that is not a number.
        let seconds = seconds.isFinite ? max(seconds, 0) : 0
        let wasFinished = lock.withLock {
            defer { (finished, target) = (false, seconds) }
            return finished
        }
        player.seek(
            to: CMTime(seconds: seconds, preferredTimescale: 600),
            toleranceBefore: .zero, toleranceAfter: .zero
        ) { [weak self] isDone in
            self?.lock.withLock {
                // A later seek has its own target.
                if self?.target == seconds { self?.target = nil }
                // At its end the player would leave the track for the next one at once.
                if wasFinished { self?.enqueue() }
            }
            // A later seek that took over tells the status itself.
            if isDone { self?.report(isSeek: true) }
        }
    }

    func adjust(_ options: PlaybackOptions) {
        lock.withLock {
            if let volume = options.volume, volume.isFinite {
                player.volume = Float(min(max(volume, 0), 1))
            }
            if let rate = options.rate, rate.isFinite {
                self.rate = Float(min(max(rate, 0.25), 4))
                applyTicks()
                if isPlaying { setRate(self.rate) }
            }
            if let repeats = options.repeats, repeats != self.repeats {
                self.repeats = repeats
                if !finished { enqueue() }
            }
        }
        report()
    }

    func close() {
        lock.withLock {
            if let ticks { player.removeTimeObserver(ticks) }
            ticks = nil
            for observation in observations { observation.invalidate() }
            itemObservation?.invalidate()
            itemObservers.forEach(NotificationCenter.default.removeObserver)
            interruption.map(NotificationCenter.default.removeObserver)
        }
        player.removeAllItems()
    }

    /// The item knows its length later than the file does.
    private var duration: Double? {
        if let known = Self.length(item.duration) { return known }
        guard case .loaded(let time) = asset.status(of: .duration) else { return nil }
        return Self.length(time)
    }

    func status() -> PlaybackStatus {
        lock.withLock {
            let duration = duration
            let position = (finished ? duration : target) ?? item.currentTime().seconds
            let playing = isPlaying && !finished && failure == nil
            return PlaybackStatus(
                sound: id,
                track: UInt32(index),
                positionMs: position.isFinite ? (position * 1000).rounded() : 0,
                durationMs: Self.milliseconds(duration),
                playing: playing,
                waiting: playing && player.timeControlStatus == .waitingToPlayAtSpecifiedRate,
                finished: finished
            )
        }
    }

    /// Tells the status when more than the position changed, or at a tick or a seek.
    private func report(isTick: Bool = false, isSeek: Bool = false) {
        lock.withLock {
            let status = status()
            let isNew =
                last.map {
                    $0.track != status.track || $0.playing != status.playing
                        || $0.waiting != status.waiting || $0.finished != status.finished
                        || $0.durationMs != status.durationMs
                } ?? true
            last = status
            guard isNew || isTick || isSeek else { return }
            reports.async { [changed] in changed(status, isTick && !isNew) }
        }
    }
}
