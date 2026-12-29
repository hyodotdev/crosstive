import AVFoundation
import AVKit
import CrosstiveRuntime
import UIKit

/// A video played by `AVPlayer`. The picture is an `AVPlayerLayer`, which also
/// starts Picture in Picture; `controls` lays the system's
/// `AVPlayerViewController` over it, and `enterFullscreen` presents another
/// one. All of them show the same player.
public final class Video: UIView, VideoSpec {
    public var events = VideoEvents()

    private let player = AVPlayer()
    private let surface = Surface()
    private let poster = UIImageView()
    private var props: VideoProps?

    private var item: AVPlayerItem?
    private var loader: HeaderLoader?
    private var itemObservers: [NSKeyValueObservation] = []
    private var itemNotifications: [NSObjectProtocol] = []
    private var observers: [NSKeyValueObservation] = []
    private var notifications: [NSObjectProtocol] = []
    private var ticker: Timer?
    private var details: Task<Void, Never>?
    private var posterTask: Task<Void, Never>?

    /// The item can play and its first position is applied.
    private var ready = false
    private var atEnd = false
    /// Where the item ended.
    private var endPosition = 0.0
    private var loadSent = false
    private var asset: (duration: CMTime, size: CGSize?)?
    /// A `seek` that came before the item could play.
    private var pendingSeek: Double?
    /// A `seek` left the end, so the video plays again once one lands.
    private var playsAfterSeek = false
    private var hasFailed = false
    private var state = VideoState.idle
    private var holdsSession = false
    private var pausedForBackground = false
    private var pausedForWindow = false
    /// The system paused it for a phone call or the like, after which it goes on.
    private var pausedForCall = false
    private var interruptions: AudioInterruptions?
    private var inBackground = UIApplication.shared.applicationState == .background
    private var hadSuperview = false

    /// The system's controls over the picture while `controls` is `true`.
    private var controller: AVPlayerViewController?
    /// The full-screen player `enterFullscreen` presented.
    private var fullscreen: AVPlayerViewController?
    private var isFullscreen = false
    private var nowPlaying: NowPlaying?

    #if os(iOS)
        private var pip: AVPictureInPictureController?
        private var pipObserver: NSKeyValueObservation?
        /// `enterPictureInPicture` came before Picture in Picture was possible.
        private var wantsPip = false
        private var pipStarting = false
        private var pipActive = false
    #endif

    public override init(frame: CGRect) {
        super.init(frame: frame)
        clipsToBounds = true
        backgroundColor = .black
        surface.frame = bounds
        surface.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        surface.playerLayer.player = player
        addSubview(surface)
        poster.frame = bounds
        poster.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        poster.clipsToBounds = true
        poster.isHidden = true
        addSubview(poster)
        observe()
    }

    /// The view is created in code only.
    @available(*, unavailable)
    required init?(coder: NSCoder) {
        nil
    }

    // MARK: Props

    public func update(_ props: VideoProps) {
        let old = self.props
        let first = old == nil
        self.props = props
        let fresh =
            first || old?.source != props.source || old?.headers != props.headers
            || old?.kind != props.kind
        if fresh {
            load(props.source, props.headers ?? [:], props.kind)
        }
        if first || old?.poster != props.poster {
            showPoster(props.poster)
        }
        player.isMuted = props.muted ?? false
        player.volume = Float(min(max(props.volume ?? 1, 0), 1))
        player.actionAtItemEnd = props.repeats == true ? .none : .pause
        player.preventsDisplaySleepDuringVideoPlayback = props.keepsAwake ?? true
        // A speed the user chose in the controls stays until `rate` or the source changes.
        if fresh || old?.rate != props.rate {
            applyRate()
        }
        if first || old?.controls != props.controls {
            applyControls()
        }
        if first || old?.contentFit != props.contentFit {
            applyFit()
        }
        if first || old?.progressIntervalMs != props.progressIntervalMs {
            applyTicker()
        }
        applyPictureInPicture()
        applyNowPlaying()
        if holdsSession, old?.audioMix != props.audioMix {
            PlaybackSession.release()
            PlaybackSession.hold(props.audioMix ?? .solo)
        }
        // A pause the user made with the controls stays until `paused` itself changes.
        if !first && old?.paused != props.paused {
            applyPlayback()
        }
        syncSession()
    }

    /// Replaces the item. Every event of the old one stops here.
    private func load(_ source: String?, _ headers: [String: String], _ kind: VideoKind?) {
        dropItem()
        defer { refreshState() }
        guard let source else { return }
        guard let url = URL(string: source), url.scheme != nil else {
            return fail("Not a URI: \(source)")
        }
        let kind = kind ?? Self.kind(of: url)
        if kind == .dash {
            return fail("DASH does not play on iOS and Apple TV; use an HLS stream: \(source)")
        }
        var options: [String: Any] = [:]
        if kind == .hls, #available(iOS 17.0, tvOS 17.0, *) {
            // Lets a stream whose URL has no `.m3u8` ending play as HLS.
            options[AVURLAssetOverrideMIMETypeKey] = "application/vnd.apple.mpegurl"
        }
        var assetURL = url
        if ["http", "https"].contains(url.scheme?.lowercased()), !headers.isEmpty {
            if kind == .hls {
                options.merge(Self.streamOptions(url, headers)) { _, new in new }
            } else {
                loader = HeaderLoader(headers: headers)
                assetURL = HeaderLoader.assetURL(url)
            }
        }
        let asset = AVURLAsset(url: assetURL, options: options)
        if let loader {
            asset.resourceLoader.setDelegate(loader, queue: loader.queue)
        }
        let item = AVPlayerItem(asset: asset)
        self.item = item
        observe(item)
        player.replaceCurrentItem(with: item)
    }

    private func dropItem() {
        details?.cancel()
        details = nil
        itemObservers.removeAll()
        for token in itemNotifications {
            NotificationCenter.default.removeObserver(token)
        }
        itemNotifications.removeAll()
        loader?.close()
        loader = nil
        if item != nil {
            player.pause()
            player.replaceCurrentItem(with: nil)
        }
        item = nil
        ready = false
        atEnd = false
        loadSent = false
        asset = nil
        pendingSeek = nil
        playsAfterSeek = false
        hasFailed = false
        #if os(iOS)
            wantsPip = false
        #endif
    }

    /// `rate` when it is a speed, otherwise normal speed.
    private var rate: Float {
        guard let rate = props?.rate, rate > 0 else { return 1 }
        return Float(rate)
    }

    private func applyRate() {
        if #available(iOS 16.0, tvOS 16.0, *) {
            player.defaultRate = rate
        }
        if player.rate != 0 {
            player.rate = rate
        }
        nowPlaying?.update()
    }

    /// Plays or pauses as `paused` says, once the item can play and the view and the app are shown.
    private func applyPlayback() {
        guard ready, let props else { return }
        guard props.paused != true else {
            pausedForWindow = false
            pausedForBackground = false
            pausedForCall = false
            player.pause()
            return
        }
        resume()
    }

    /// Plays now, or once the view and the app are shown, which call this again.
    private func resume() {
        guard ready, let props else { return }
        pausedForWindow = isOffWindow
        pausedForBackground =
            inBackground && props.playsInBackground != true && !pictureInPictureShown
        guard !pausedForWindow, !pausedForBackground else { return }
        if atEnd {
            atEnd = false
            player.seek(to: .zero)
        }
        play()
    }

    private func play() {
        if #available(iOS 16.0, tvOS 16.0, *) {
            // Plays at `defaultRate`, where the system's controls keep the user's speed.
            player.play()
        } else {
            player.rate = rate
        }
        syncSession()
    }

    /// A muted video leaves other apps' sound alone, unless it plays on in the background or in
    /// Picture in Picture, which need the session.
    private var wantsSound: Bool {
        props?.muted != true || props?.playsInBackground == true
            || props?.pictureInPicture == true
    }

    /// Holds the audio session while the player means to play with sound.
    private func syncSession() {
        let sounding = wantsSound && ready && !atEnd && player.rate != 0
        if holdsSession, !sounding {
            holdsSession = false
            PlaybackSession.release()
        } else if !holdsSession, sounding {
            holdsSession = true
            PlaybackSession.hold(props?.audioMix ?? .solo)
        }
    }

    private func applyFit() {
        let fit = props?.contentFit ?? .contain
        let gravity: AVLayerVideoGravity =
            switch fit {
            case .contain: .resizeAspect
            case .cover: .resizeAspectFill
            case .fill: .resize
            }
        surface.playerLayer.videoGravity = gravity
        controller?.videoGravity = gravity
        poster.contentMode =
            switch fit {
            case .contain: .scaleAspectFit
            case .cover: .scaleAspectFill
            case .fill: .scaleToFill
            }
    }

    /// Ticks while the video plays. The player's own time observer would tick faster at a higher rate.
    private func applyTicker() {
        ticker?.invalidate()
        ticker = nil
        let interval = props?.progressIntervalMs ?? 250
        guard interval > 0, state == .playing else { return }
        let ticker = Timer(timeInterval: TimeInterval(interval) / 1000, repeats: true) {
            [weak self] _ in
            MainActor.assumeIsolated { self?.tick() }
        }
        RunLoop.main.add(ticker, forMode: .common)
        self.ticker = ticker
    }

    private func tick() {
        guard ready, player.timeControlStatus == .playing else { return }
        events.progressed(
            VideoProgress(
                positionMs: Self.milliseconds(position), bufferedMs: Self.milliseconds(buffered),
                durationMs: durationMs(item?.duration)))
    }

    private var position: Double {
        max(0, Self.seconds(player.currentTime()))
    }

    /// The end of the loaded range that holds the position.
    private var buffered: Double {
        let now = player.currentTime()
        for value in item?.loadedTimeRanges ?? [] {
            let range = value.timeRangeValue
            if range.containsTime(now) || range.start > now {
                return Self.seconds(range.end)
            }
        }
        return position
    }

    // MARK: Poster

    private func showPoster(_ uri: String?) {
        posterTask?.cancel()
        poster.image = nil
        refreshPoster()
        guard let uri, let url = URL(string: uri) else { return }
        posterTask = Task { [weak self] in
            // URLSession also reads `file://` URLs.
            guard let (data, _) = try? await URLSession.shared.data(from: url),
                let image = await UIImage(data: data)?.byPreparingForDisplay(),
                !Task.isCancelled, let self
            else { return }
            self.poster.image = image
            self.refreshPoster()
        }
    }

    private func refreshPoster() {
        poster.isHidden = poster.image == nil || surface.playerLayer.isReadyForDisplay
    }

    // MARK: Controls of the system

    private func applyNowPlaying() {
        if let details = props?.nowPlaying, props?.playsInBackground == true {
            if let nowPlaying {
                nowPlaying.show(details)
            } else {
                nowPlaying = NowPlaying(player: player, details: details, source: self)
                nowPlaying?.update()
            }
        } else {
            nowPlaying?.hide()
            nowPlaying = nil
        }
        #if os(iOS)
            // Two of them would answer each button twice.
            controller?.updatesNowPlayingInfoCenter = nowPlaying == nil
            fullscreen?.updatesNowPlayingInfoCenter = nowPlaying == nil
        #endif
    }

    // MARK: Controls

    private func applyControls() {
        if props?.controls == true {
            installController()
        } else if let controller {
            controller.willMove(toParent: nil)
            controller.view.removeFromSuperview()
            controller.removeFromParent()
            controller.player = nil
            self.controller = nil
            insertSubview(poster, aboveSubview: surface)
            poster.frame = bounds
        }
    }

    /// Lays the system's controls over the picture, once the view is in a view controller.
    private func installController() {
        guard props?.controls == true, controller == nil, window != nil,
            let parent = parentController
        else { return }
        let controller = AVPlayerViewController()
        controller.delegate = self
        controller.player = player
        controller.showsPlaybackControls = true
        parent.addChild(controller)
        controller.view.frame = bounds
        controller.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        controller.view.backgroundColor = .clear
        insertSubview(controller.view, aboveSubview: surface)
        controller.didMove(toParent: parent)
        controller.contentOverlayView?.addSubview(poster)
        poster.frame = controller.contentOverlayView?.bounds ?? bounds
        self.controller = controller
        applyFit()
        applyPictureInPicture()
        applyNowPlaying()
    }

    private var parentController: UIViewController? {
        var responder = next
        while let current = responder {
            if let controller = current as? UIViewController { return controller }
            responder = current.next
        }
        return nil
    }

    /// A view off screen stops, as on Android, unless it shows full screen or in Picture in Picture.
    public override func didMoveToWindow() {
        super.didMoveToWindow()
        if window != nil {
            installController()
            if pausedForWindow {
                pausedForWindow = false
                resume()
            }
        } else {
            pauseOffWindow()
        }
    }

    private func pauseOffWindow() {
        guard isOffWindow, player.timeControlStatus != .paused else { return }
        pausedForWindow = true
        player.pause()
    }

    /// Whether the video shows nowhere: not in the view, full screen, or Picture in Picture.
    private var isOffWindow: Bool {
        window == nil && !isFullscreen && fullscreen == nil && !pictureInPictureShown
    }

    private var pictureInPictureShown: Bool {
        #if os(iOS)
            pipActive || pipStarting
        #else
            false
        #endif
    }

    public override func didMoveToSuperview() {
        super.didMoveToSuperview()
        if superview != nil {
            hadSuperview = true
        } else if hadSuperview {
            tearDown()
        }
    }

    // MARK: Commands

    public func seekTo(positionMs: Double) { seek(to: positionMs / 1000) }

    func seek(to seconds: Double) {
        guard let item, ready else {
            pendingSeek = seconds
            return
        }
        if atEnd { playsAfterSeek = true }
        atEnd = false
        let id = ObjectIdentifier(item)
        player.seek(
            to: CMTime(seconds: max(0, seconds), preferredTimescale: 600), toleranceBefore: .zero,
            toleranceAfter: .zero
        ) { [weak self] finished in
            // A later seek interrupted this one, and reports instead.
            guard finished else { return }
            onMain { [self] in
                guard let self, let item = self.item, ObjectIdentifier(item) == id else { return }
                self.events.seeked(VideoPosition(positionMs: Self.milliseconds(self.position)))
                self.nowPlaying?.update()
                if self.playsAfterSeek {
                    self.playsAfterSeek = false
                    self.applyPlayback()
                }
                self.refreshState()
            }
        }
    }

    public func enterFullscreen() {
        guard fullscreen == nil, !isFullscreen, let presenter = topController else { return }
        let full = AVPlayerViewController()
        full.delegate = self
        full.player = player
        full.modalPresentationStyle = .fullScreen
        #if os(iOS)
            full.allowsPictureInPicturePlayback = props?.pictureInPicture == true
            full.updatesNowPlayingInfoCenter = nowPlaying == nil
        #endif
        fullscreen = full
        presenter.present(full, animated: true) { [weak self] in
            self?.setFullscreen(true)
        }
    }

    public func exitFullscreen() {
        if let full = fullscreen {
            fullscreen = nil
            full.dismiss(animated: true) { [weak self] in self?.setFullscreen(false) }
        } else if isFullscreen, let controller, controller.presentedViewController != nil {
            // The controls' own full-screen player, which the user opened.
            controller.dismiss(animated: true) { [weak self] in self?.setFullscreen(false) }
        }
    }

    public func enterPictureInPicture() {
        #if os(iOS)
            guard ready, let pip, !pip.isPictureInPictureActive else { return }
            if pip.isPictureInPicturePossible {
                pip.startPictureInPicture()
            } else {
                wantsPip = true
            }
        #endif
    }

    private var topController: UIViewController? {
        var top = window?.rootViewController
        while let presented = top?.presentedViewController, !presented.isBeingDismissed {
            top = presented
        }
        return top
    }

    private func setFullscreen(_ on: Bool) {
        guard isFullscreen != on else { return }
        isFullscreen = on
        events.fullscreenChanged(VideoFullscreen(fullscreen: on))
    }

    // MARK: Picture in Picture

    private func applyPictureInPicture() {
        #if os(iOS)
            let allowed = props?.pictureInPicture == true
            controller?.allowsPictureInPicturePlayback = allowed
            controller?.canStartPictureInPictureAutomaticallyFromInline = allowed
            if allowed, pip == nil, AVPictureInPictureController.isPictureInPictureSupported() {
                let pip = AVPictureInPictureController(
                    contentSource: .init(playerLayer: surface.playerLayer))
                pip.delegate = self
                pipObserver = pip.observe(\.isPictureInPicturePossible) { [weak self] _, _ in
                    onMain { [self] in self?.startWantedPip() }
                }
                self.pip = pip
            } else if !allowed, let pip {
                if pip.isPictureInPictureActive { pip.stopPictureInPicture() }
                pipObserver = nil
                self.pip = nil
                wantsPip = false
            }
            // The controls start it themselves when they show.
            pip?.canStartPictureInPictureAutomaticallyFromInline = allowed && controller == nil
        #endif
    }

    #if os(iOS)
        private func startWantedPip() {
            guard wantsPip, let pip, pip.isPictureInPicturePossible else { return }
            wantsPip = false
            pip.startPictureInPicture()
        }

        private func setPip(_ active: Bool) {
            let changed = pipActive != active
            pipStarting = false
            pipActive = active
            // The view may have left its screen while the small window showed.
            pauseOffWindow()
            guard changed else { return }
            events.pictureInPictureChanged(VideoPictureInPicture(active: active))
        }
    #endif

    // MARK: Observing

    private func observe() {
        observers.append(
            player.observe(\.timeControlStatus) { [weak self] _, _ in
                onMain { [self] in self?.refreshState() }
            })
        observers.append(
            surface.playerLayer.observe(\.isReadyForDisplay) { [weak self] _, _ in
                onMain { [self] in self?.refreshPoster() }
            })
        let center = NotificationCenter.default
        notifications.append(
            center.addObserver(
                forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main
            ) { [weak self] _ in
                MainActor.assumeIsolated { self?.enterBackground() }
            })
        notifications.append(
            center.addObserver(
                forName: UIApplication.willEnterForegroundNotification, object: nil, queue: .main
            ) { [weak self] _ in
                MainActor.assumeIsolated { self?.enterForeground() }
            })
        notifications.append(
            center.addObserver(
                forName: UIApplication.didBecomeActiveNotification, object: nil, queue: .main
            ) { [weak self] _ in
                MainActor.assumeIsolated {
                    // A view made while the app was on its way back missed the notification above.
                    if self?.inBackground == true { self?.enterForeground() }
                }
            })
        notifications.append(
            center.addObserver(
                forName: AVPlayer.rateDidChangeNotification, object: player, queue: .main
            ) { [weak self] notification in
                let isCall = notification.userInfo?.values.contains {
                    $0 as? AVPlayer.RateDidChangeReason == .audioSessionInterrupted
                }
                MainActor.assumeIsolated { self?.pausedForCall = isCall == true }
            })
        interruptions = AudioInterruptions { [weak self] change in
            guard change == .mayResume else { return }
            Task { @MainActor in
                if self?.pausedForCall == true { self?.resume() }
            }
        }
    }

    private func observe(_ item: AVPlayerItem) {
        itemObservers.append(
            item.observe(\.status) { [weak self] _, _ in
                onMain { [self] in self?.statusChanged() }
            })
        itemObservers.append(
            item.observe(\.presentationSize) { [weak self] _, _ in
                onMain { [self] in self?.sendLoad() }
            })
        itemObservers.append(
            item.observe(\.tracks) { [weak self] _, _ in
                onMain { [self] in self?.sendLoad() }
            })
        let center = NotificationCenter.default
        itemNotifications.append(
            center.addObserver(
                forName: AVPlayerItem.timeJumpedNotification, object: item, queue: .main
            ) { [weak self] _ in
                MainActor.assumeIsolated { self?.refreshState() }
            })
        itemNotifications.append(
            center.addObserver(
                forName: AVPlayerItem.didPlayToEndTimeNotification, object: item, queue: .main
            ) { [weak self] _ in
                MainActor.assumeIsolated { self?.reachedEnd() }
            })
        itemNotifications.append(
            center.addObserver(
                forName: AVPlayerItem.failedToPlayToEndTimeNotification, object: item,
                queue: .main
            ) { [weak self] notification in
                let error = notification.userInfo?[AVPlayerItemFailedToPlayToEndTimeErrorKey]
                let message = (error as? Error)?.localizedDescription ?? "The video stopped."
                MainActor.assumeIsolated { self?.fail(message) }
            })
    }

    private func statusChanged() {
        guard let item else { return }
        switch item.status {
        case .readyToPlay where !ready:
            readDetails(of: item)
            let start = pendingSeek ?? (props?.startPositionMs ?? 0) / 1000
            let seeked = pendingSeek != nil
            pendingSeek = nil
            guard seeked || start > 0 else { return becameReady() }
            let id = ObjectIdentifier(item)
            player.seek(
                to: CMTime(seconds: max(0, start), preferredTimescale: 600), toleranceBefore: .zero,
                toleranceAfter: .zero
            ) { [weak self] _ in
                onMain { [self] in
                    guard let self, let item = self.item, ObjectIdentifier(item) == id else {
                        return
                    }
                    // A seek made meanwhile reports instead, once it lands.
                    if seeked && self.pendingSeek == nil {
                        self.events.seeked(
                            VideoPosition(positionMs: Self.milliseconds(self.position)))
                    }
                    self.becameReady()
                }
            }
        case .failed:
            fail(item.error?.localizedDescription ?? "The video cannot be played.")
        default:
            break
        }
    }

    private func becameReady() {
        ready = true
        // A `seekTo` made while the `startPositionMs` seek was on its way.
        if let seconds = pendingSeek {
            pendingSeek = nil
            seek(to: seconds)
        }
        applyPlayback()
        refreshState()
        sendLoad()
    }

    /// Reads the length and the turned size of the picture from the asset.
    private func readDetails(of item: AVPlayerItem) {
        let asset = item.asset
        let id = ObjectIdentifier(item)
        details = Task { [weak self] in
            let duration = (try? await asset.load(.duration)) ?? .indefinite
            var size: CGSize?
            if let track = try? await asset.loadTracks(withMediaType: .video).first,
                let (natural, transform) = try? await track.load(.naturalSize, .preferredTransform)
            {
                let turned = natural.applying(transform)
                size = CGSize(width: abs(turned.width), height: abs(turned.height))
            } else if let tracks = try? await asset.load(.tracks), !tracks.isEmpty {
                // A file with sound only.
                size = .zero
            }
            guard let self, !Task.isCancelled, let current = self.item,
                ObjectIdentifier(current) == id
            else { return }
            self.asset = (duration, size)
            self.sendLoad()
        }
    }

    /// Sends `loaded` once the length and size are known. A stream lists no tracks,
    /// so its size comes from the player once the first picture arrives, unless it has only sound.
    private func sendLoad() {
        guard !loadSent, let item, let asset else { return }
        let size = asset.size ?? item.presentationSize
        guard size != .zero || asset.size == .zero || (ready && hasOnlySound(item)) else { return }
        loadSent = true
        events.loaded(
            VideoLoad(
                durationMs: durationMs(asset.duration),
                width: UInt32(size.width.rounded()), height: UInt32(size.height.rounded()),
                live: asset.duration.isIndefinite))
    }

    private func hasOnlySound(_ item: AVPlayerItem) -> Bool {
        let types = item.tracks.compactMap { $0.assetTrack?.mediaType }
        return types.contains(.audio) && !types.contains(.video)
    }

    private func reachedEnd() {
        guard props?.repeats != true else {
            player.seek(to: .zero) { [weak self] _ in
                // The system's controls count on from the end otherwise.
                onMain { [self] in self?.nowPlaying?.update() }
            }
            return
        }
        atEnd = true
        endPosition = position
        refreshState()
        events.ended(VideoPosition(positionMs: Self.milliseconds(position)))
    }

    /// Reports the first failure; the player may report one problem twice.
    private func fail(_ message: String) {
        guard !hasFailed else { return }
        hasFailed = true
        ready = false
        events.failed(VideoFailure(message: message))
        refreshState()
    }

    private func refreshState() {
        // The system's controls play an ended video again without telling this view.
        if atEnd, player.timeControlStatus == .playing, position < endPosition - 0.1 {
            atEnd = false
        }
        let next: VideoState
        if item == nil || !ready || item?.status == .failed {
            next = .idle
        } else if atEnd {
            next = .ended
        } else {
            next =
                switch player.timeControlStatus {
                case .playing: .playing
                case .waitingToPlayAtSpecifiedRate: .buffering
                default: .paused
                }
        }
        syncSession()
        guard next != state else { return }
        let starts = next.isStarted && !state.isStarted
        state = next
        applyTicker()
        nowPlaying?.update(starts: starts)
        events.stateChanged(VideoStateChange(state: next))
    }

    // MARK: Background

    private func enterBackground() {
        inBackground = true
        if pictureInPictureShown { return }
        if props?.playsInBackground == true {
            // A player shown in a layer stops in the background; one without keeps its sound.
            surface.playerLayer.player = nil
            controller?.player = nil
            fullscreen?.player = nil
        } else if player.timeControlStatus != .paused {
            pausedForBackground = true
            player.pause()
        }
    }

    private func enterForeground() {
        inBackground = false
        surface.playerLayer.player = player
        controller?.player = player
        fullscreen?.player = player
        if pausedForBackground {
            pausedForBackground = false
            resume()
        }
    }

    // MARK: Removal

    /// The view left the screen for good: nothing plays or emits after this.
    private func tearDown() {
        events = VideoEvents()
        #if os(iOS)
            if let pip, pip.isPictureInPictureActive { pip.stopPictureInPicture() }
            pip = nil
            pipObserver = nil
        #endif
        nowPlaying?.hide()
        nowPlaying = nil
        fullscreen?.dismiss(animated: false)
        fullscreen = nil
        props?.controls = false
        applyControls()
        ticker?.invalidate()
        ticker = nil
        posterTask?.cancel()
        dropItem()
        observers.removeAll()
        for token in notifications {
            NotificationCenter.default.removeObserver(token)
        }
        notifications.removeAll()
        if holdsSession {
            holdsSession = false
            PlaybackSession.release()
        }
        props = nil
    }

    // MARK: Helpers

    private static func milliseconds(_ seconds: Double) -> Double { (seconds * 1000).rounded() }

    /// `nil` for a live stream, which has no length.
    private func durationMs(_ time: CMTime?) -> Double? {
        let seconds = Self.seconds(time)
        return seconds > 0 ? Self.milliseconds(seconds) : nil
    }

    private static func seconds(_ time: CMTime?) -> Double {
        guard let time, time.isNumeric else { return 0 }
        return time.seconds
    }

    /// What a URL holds, told from its ending.
    private static func kind(of url: URL) -> VideoKind {
        switch url.pathExtension.lowercased() {
        case "m3u8", "m3u": .hls
        case "mpd": .dash
        default: .file
        }
    }

    /// AVFoundation sends only cookies and the user agent with an HLS stream's requests.
    private static func streamOptions(_ url: URL, _ headers: [String: String])
        -> [String: Any]
    {
        var options: [String: Any] = [:]
        for (name, value) in headers {
            switch name.lowercased() {
            case "cookie":
                options[AVURLAssetHTTPCookiesKey] = cookies(value, for: url)
            case "user-agent":
                if #available(iOS 16.0, tvOS 16.0, *) {
                    options[AVURLAssetHTTPUserAgentKey] = value
                }
            default:
                break
            }
        }
        return options
    }

    private static func cookies(_ header: String, for url: URL) -> [HTTPCookie] {
        header.split(separator: ";").compactMap { pair in
            let parts = pair.split(separator: "=", maxSplits: 1)
            guard parts.count == 2 else { return nil }
            var properties: [HTTPCookiePropertyKey: Any] = [
                .name: parts[0].trimmingCharacters(in: .whitespaces),
                .value: parts[1].trimmingCharacters(in: .whitespaces),
                .domain: url.host ?? "",
                .path: "/",
            ]
            // Keeps it from a redirect to `http`.
            if url.scheme?.lowercased() == "https" { properties[.secure] = "TRUE" }
            return HTTPCookie(properties: properties)
        }
    }
}

extension VideoState {
    /// Whether it plays or waits for more to load.
    fileprivate var isStarted: Bool { self == .playing || self == .buffering }
}

extension Video: NowPlayingSource {
    var nowPlayingStatus: NowPlayingStatus {
        NowPlayingStatus(
            position: position, duration: Self.seconds(item?.duration), speed: Double(rate),
            isPlaying: state == .playing, isStarted: state.isStarted)
    }

    func playFromControls() {
        guard ready else { return }
        if atEnd {
            atEnd = false
            player.seek(to: .zero)
        }
        play()
    }

    func pauseFromControls() { player.pause() }
}

// MARK: - Delegates

extension Video: @MainActor AVPlayerViewControllerDelegate {
    #if os(iOS)
        public func playerViewController(
            _ playerViewController: AVPlayerViewController,
            willBeginFullScreenPresentationWithAnimationCoordinator coordinator:
                UIViewControllerTransitionCoordinator
        ) {
            coordinator.animate(alongsideTransition: nil) { [weak self] context in
                if !context.isCancelled { self?.setFullscreen(true) }
            }
        }

        public func playerViewController(
            _ playerViewController: AVPlayerViewController,
            willEndFullScreenPresentationWithAnimationCoordinator coordinator:
                UIViewControllerTransitionCoordinator
        ) {
            coordinator.animate(alongsideTransition: nil) { [weak self] context in
                guard let self, !context.isCancelled else { return }
                if playerViewController === self.fullscreen { self.fullscreen = nil }
                self.setFullscreen(false)
            }
        }

        public func playerViewControllerWillStartPictureInPicture(
            _ playerViewController: AVPlayerViewController
        ) {
            pipStarting = true
        }

        public func playerViewControllerDidStartPictureInPicture(
            _ playerViewController: AVPlayerViewController
        ) {
            setPip(true)
        }

        public func playerViewController(
            _ playerViewController: AVPlayerViewController,
            failedToStartPictureInPictureWithError error: Error
        ) {
            setPip(false)
        }

        public func playerViewControllerDidStopPictureInPicture(
            _ playerViewController: AVPlayerViewController
        ) {
            setPip(false)
        }

        public func playerViewController(
            _ playerViewController: AVPlayerViewController,
            restoreUserInterfaceForPictureInPictureStopWithCompletionHandler completionHandler:
                @escaping (Bool) -> Void
        ) {
            completionHandler(true)
        }
    #else
        public func playerViewControllerDidEndDismissalTransition(
            _ playerViewController: AVPlayerViewController
        ) {
            guard playerViewController === fullscreen else { return }
            fullscreen = nil
            setFullscreen(false)
        }
    #endif
}

#if os(iOS)
    extension Video: @MainActor AVPictureInPictureControllerDelegate {
        public func pictureInPictureControllerWillStartPictureInPicture(
            _ pictureInPictureController: AVPictureInPictureController
        ) {
            pipStarting = true
        }

        public func pictureInPictureControllerDidStartPictureInPicture(
            _ pictureInPictureController: AVPictureInPictureController
        ) {
            setPip(true)
        }

        public func pictureInPictureController(
            _ pictureInPictureController: AVPictureInPictureController,
            failedToStartPictureInPictureWithError error: Error
        ) {
            setPip(false)
        }

        public func pictureInPictureControllerDidStopPictureInPicture(
            _ pictureInPictureController: AVPictureInPictureController
        ) {
            setPip(false)
        }

        public func pictureInPictureController(
            _ pictureInPictureController: AVPictureInPictureController,
            restoreUserInterfaceForPictureInPictureStopWithCompletionHandler completionHandler:
                @escaping (Bool) -> Void
        ) {
            completionHandler(true)
        }
    }
#endif

/// A view whose layer is the picture.
private final class Surface: UIView {
    override class var layerClass: AnyClass { AVPlayerLayer.self }

    // The layer is an `AVPlayerLayer` by `layerClass`.
    var playerLayer: AVPlayerLayer { layer as! AVPlayerLayer }
}

/// Runs `work` on the main thread: now when this is it, otherwise soon.
private func onMain(_ work: @escaping @MainActor @Sendable () -> Void) {
    if Thread.isMainThread {
        MainActor.assumeIsolated(work)
    } else {
        DispatchQueue.main.async { MainActor.assumeIsolated(work) }
    }
}
