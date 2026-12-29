import CrosstiveRuntime
import PhotosUI
import UIKit

/// One Live Photo in the system's own view.
final class LivePhotoView: UIView, LivePhotoViewSpec {
    var events = LivePhotoViewEvents()

    private let view = PHLivePhotoView()
    /// The photo alone, when the video cannot play.
    private let still = UIImageView()
    private var props: LivePhotoViewProps?
    private var request: PHLivePhotoRequestID?
    /// Counts the photos, so a slow one does not replace the one after it.
    private var turn = 0

    override init(frame: CGRect) {
        super.init(frame: frame)
        for view in [still, view] {
            view.frame = bounds
            view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
            view.clipsToBounds = true
            addSubview(view)
        }
        view.delegate = self
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        nil
    }

    deinit {
        if let request { PHLivePhoto.cancelRequest(withRequestID: request) }
    }

    func update(_ props: LivePhotoViewProps) {
        let old = self.props
        self.props = props
        view.contentMode = props.contentFit == .cover ? .scaleAspectFill : .scaleAspectFit
        still.contentMode = view.contentMode
        view.isMuted = props.muted == true
        view.playbackGestureRecognizer.isEnabled = props.playsOnPress != false
        if old?.photoUri != props.photoUri || old?.videoUri != props.videoUri { load(props) }
    }

    func play() { view.startPlayback(with: .full) }

    func stop() { view.stopPlayback() }

    private func load(_ props: LivePhotoViewProps) {
        turn += 1
        let turn = turn
        if let request { PHLivePhoto.cancelRequest(withRequestID: request) }
        request = nil
        view.livePhoto = nil
        still.image = nil
        guard let photoFile = Self.file(props.photoUri) else {
            return events.failed(LivePhotoFailure(reason: .notFound))
        }
        guard let videoFile = Self.file(props.videoUri) else {
            still.image = UIImage(contentsOfFile: photoFile.path)
            return events.failed(LivePhotoFailure(reason: .notFound))
        }
        request = PHLivePhoto.request(
            withResourceFileURLs: [photoFile, videoFile], placeholderImage: nil, targetSize: .zero,
            contentMode: .default
        ) { [weak self] photo, info in
            guard let self, self.turn == turn else { return }
            // The still photo comes first, and the one that plays after it.
            if let photo { self.view.livePhoto = photo }
            guard info[PHLivePhotoInfoIsDegradedKey] as? Bool != true,
                info[PHLivePhotoInfoCancelledKey] as? Bool != true
            else { return }
            self.request = nil
            if photo == nil || info[PHLivePhotoInfoErrorKey] != nil {
                if self.view.livePhoto == nil {
                    self.still.image = UIImage(contentsOfFile: photoFile.path)
                }
                self.events.failed(LivePhotoFailure(reason: .unreadable))
            } else {
                self.events.loaded()
            }
        }
    }

    private static func file(_ uri: String) -> URL? {
        guard let url = URL(string: uri), url.isFileURL,
            FileManager.default.isReadableFile(atPath: url.path)
        else { return nil }
        return url
    }
}

extension LivePhotoView: PHLivePhotoViewDelegate {
    func livePhotoView(
        _: PHLivePhotoView, willBeginPlaybackWith _: PHLivePhotoViewPlaybackStyle
    ) {
        events.started()
    }

    func livePhotoView(_: PHLivePhotoView, didEndPlaybackWith _: PHLivePhotoViewPlaybackStyle) {
        events.ended()
    }
}
