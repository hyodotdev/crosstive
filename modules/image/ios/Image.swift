import CrosstiveRuntime
import SDWebImage
import UIKit

/// A picture loaded with SDWebImage, shown over a placeholder or a BlurHash until it arrives.
public final class Image: UIView, ImageSpec {
    public var events = ImageEvents()

    private let placeholderView = UIImageView()
    private let pictureView = SDAnimatedImageView()
    private var props = ImageProps(
        source: nil, headers: nil, placeholder: nil, blurhash: nil, contentFit: nil,
        contentPosition: nil, transitionMs: nil, recyclingKey: nil, priority: nil,
        cachePolicy: nil, tintColor: nil, blurRadius: nil, autoplays: nil, downscale: nil,
        description: nil)

    /// The request that runs or ran last; another starts only when what it asks for changes.
    private var request: Request?
    private var operation: SDWebImageCombinedOperation?
    /// Counts requests, so an answer to an earlier one is dropped.
    private var generation = 0
    /// The picture on screen, as it loaded.
    private var picture: Picture?
    /// Runs once the picture is drawn with the blur asked for last; a newer blur keeps it.
    private var rendered: (@MainActor () -> Void)?

    private var placeholderRequest: String?
    private var placeholderOperation: SDWebImageCombinedOperation?
    /// The placeholder picture as it loaded; a BlurHash fills the view instead.
    private var placeholderPicture: UIImage?
    private var placeholderFills = false
    /// The size the BlurHash was last asked for, whether or not it decoded.
    private var placeholderSize: CGSize?

    /// What decides the bytes and the decoded size: a change of anything else does not reload.
    private struct Request: Equatable {
        let source: String
        let headers: [String: String]?
        let policy: CachePolicy
        /// Pixels the picture must cover, or nil for its own size.
        let box: CGSize?

        /// Whether a picture loaded for this request also serves `other`.
        func serves(_ other: Request) -> Bool {
            guard source == other.source, headers == other.headers, policy == other.policy
            else { return false }
            guard let box else { return true }
            guard let wanted = other.box else { return false }
            return wanted.width <= box.width && wanted.height <= box.height
        }
    }

    private struct Picture {
        let image: UIImage
        let source: String
        let recyclingKey: String?
        /// Own size in points, which `none` and `scaleDown` show.
        let size: CGSize
    }

    public override init(frame: CGRect) {
        super.init(frame: frame)
        Pictures.started
        // A covering picture is cropped to the view; the corners are the container's.
        clipsToBounds = true
        accessibilityTraits = .image
        for view in [placeholderView, pictureView] {
            view.contentMode = .scaleToFill
            view.isAccessibilityElement = false
            addSubview(view)
        }
        pictureView.resetFrameIndexWhenStopped = false
        pictureView.clearBufferWhenStopped = false
    }

    /// The view is made in code only.
    required init?(coder: NSCoder) {
        nil
    }

    deinit {
        operation?.cancel()
        placeholderOperation?.cancel()
    }

    public func update(_ props: ImageProps) {
        let previous = self.props
        self.props = props
        isAccessibilityElement = props.description != nil
        accessibilityElementsHidden = props.description == nil
        accessibilityLabel = props.description
        pictureView.autoPlayAnimatedImage = props.autoplays ?? true
        if previous.autoplays != props.autoplays {
            if props.autoplays == false { stopAnimating() } else { startAnimating() }
        }
        let tint = Pictures.color(props.tintColor)
        pictureView.tintColor = tint
        placeholderView.tintColor = tint
        if previous.tintColor != props.tintColor || previous.blurRadius != props.blurRadius {
            placeholderView.image =
                placeholderFills ? placeholderPicture : placeholderPicture.map(tinted)
            render()
        }
        if previous.placeholder != props.placeholder || previous.blurhash != props.blurhash {
            loadPlaceholder()
        }
        setNeedsLayout()
        load()
    }

    public func startAnimating() {
        pictureView.startAnimating()
    }

    public func stopAnimating() {
        pictureView.stopAnimating()
    }

    public override func layoutSubviews() {
        super.layoutSubviews()
        placeholderView.frame =
            placeholderFills ? bounds : frame(for: placeholderPicture?.size ?? .zero)
        pictureView.frame = frame(for: picture?.size ?? .zero)
        if placeholderFills, placeholderSize != blurhashSize {
            loadPlaceholder()
        }
        load()
    }

    public override func didMoveToWindow() {
        super.didMoveToWindow()
        guard window == nil else { return load() }
        // Off screen the decoded picture goes back to the cache, which a return reads at once.
        cancel()
        request = nil
        clearPicture()
    }

    // MARK: Loading

    /// Starts loading when what the request asks for changed, and the view knows its size.
    private func load() {
        guard let source = props.source else {
            cancel()
            request = nil
            clearPicture()
            placeholderView.isHidden = true
            return
        }
        // Loads only on screen, and once the view has a size unless the picture keeps its own.
        guard window != nil else { return }
        let fullSize = props.downscale == false || props.contentFit == ContentFit.none
        let scale = traitCollection.displayScale
        if !fullSize, bounds.isEmpty || scale == 0 { return }
        let next = Request(
            source: source, headers: props.headers, policy: props.cachePolicy ?? .disk,
            box: fullSize
                ? nil
                : CGSize(
                    width: (bounds.width * scale).rounded(.up),
                    height: (bounds.height * scale).rounded(.up)))
        if let request, request.serves(next) { return }
        cancel()
        request = next
        if let shown = picture, shown.source != source, shown.recyclingKey != props.recyclingKey {
            clearPicture()
        }
        if picture == nil { placeholderView.isHidden = false }
        events.loadStarted(ImageRequest(source: source))
        guard let url = Pictures.url(source) else {
            return fail(source, "`\(source)` is not a URI")
        }

        // A full-size picture in memory, from `prefetch` or a larger view, serves any box.
        if next.box != nil, next.policy != .none,
            let image = SDImageCache.shared.imageFromMemoryCache(forKey: Pictures.fullSizeKey(url))
        {
            return show(image, source, from: .memory)
        }

        let (options, base) = Pictures.request(
            url, headers: next.headers, policy: next.policy, priority: props.priority ?? .normal)
        var context = base
        context[.animatedImageClass] = SDAnimatedImage.self
        context[.callbackQueue] = SDCallbackQueue.main
        context[.imageDecodeOptions] = [SDImageCoderOption.pictureSource: source]
        context[.imageThumbnailPixelSize] = NSValue(cgSize: next.box ?? Pictures.fullSize)
        let current = generation
        operation = SDWebImageManager.shared.loadImage(
            with: url, options: options, context: context,
            progress: { @Sendable [weak self] received, expected, _ in
                guard let view = self else { return }
                DispatchQueue.main.async {
                    MainActor.assumeIsolated {
                        guard view.generation == current else { return }
                        view.events.progressed(
                            ImageProgress(
                                source: source, bytes: Double(received),
                                total: expected > 0 ? Double(expected) : nil))
                    }
                }
            },
            completed: { @Sendable [weak self] image, _, error, cacheType, finished, _ in
                guard finished, let view = self else { return }
                let message = error.map { ($0 as NSError).localizedDescription }
                let cancelled = (error as NSError?)?.code == SDWebImageError.cancelled.rawValue
                Self.onMain {
                    guard view.generation == current, !cancelled else { return }
                    view.operation = nil
                    if let image {
                        view.show(image, source, from: cacheType)
                    } else {
                        view.fail(source, message ?? "The picture could not be decoded")
                    }
                }
            })
    }

    private func cancel() {
        generation += 1
        operation?.cancel()
        operation = nil
    }

    private func fail(_ source: String, _ message: String) {
        clearPicture()
        placeholderView.isHidden = false
        events.failed(ImageFailure(source: source, message: message))
    }

    private func show(_ image: UIImage, _ source: String, from cacheType: SDImageCacheType) {
        let pixels =
            Pictures.pixelSizes.object(forKey: source as NSString)?.cgSizeValue
            ?? CGSize(
                width: image.size.width * image.scale, height: image.size.height * image.scale)
        // A picture kept from before, for the same recycling key, is replaced without a fade.
        let replacing = picture != nil
        picture = Picture(
            image: image, source: source, recyclingKey: props.recyclingKey,
            size: CGSize(width: pixels.width / image.scale, height: pixels.height / image.scale))
        setNeedsLayout()
        layoutIfNeeded()
        let current = generation
        rendered = { [weak self] in
            guard let self, self.generation == current else { return }
            let from: ImageOrigin =
                switch cacheType {
                case .memory: .memory
                case .disk, .all: .disk
                default: .source
                }
            let fade = Double(self.props.transitionMs ?? 0) / 1000
            if fade > 0, from != .memory, !replacing {
                self.pictureView.alpha = 0
                UIView.animate(
                    withDuration: fade, delay: 0, options: [.allowUserInteraction],
                    animations: { self.pictureView.alpha = 1 },
                    completion: { _ in self.placeholderView.isHidden = self.picture != nil })
            } else {
                self.placeholderView.isHidden = true
            }
            self.events.loaded(
                ImageLoad(
                    source: source, width: UInt32(pixels.width), height: UInt32(pixels.height),
                    from: from, animated: image.sd_isAnimated))
        }
        render()
    }

    private func clearPicture() {
        picture = nil
        rendered = nil
        pictureView.layer.removeAllAnimations()
        pictureView.image = nil
        pictureView.alpha = 1
    }

    /// Draws a still picture as a template, so `tintColor` colors every opaque pixel.
    private func tinted(_ image: UIImage) -> UIImage {
        guard props.tintColor != nil, !image.sd_isAnimated else { return image }
        return image.withRenderingMode(.alwaysTemplate)
    }

    /// Puts the picture on screen with its tint, and blurred by `blurRadius` points off the
    /// main thread, then calls `rendered`.
    private func render() {
        guard let shown = picture else { return }
        let radius = props.blurRadius ?? 0
        guard radius > 0, !shown.image.sd_isAnimated else {
            pictureView.image = tinted(shown.image)
            return finishRender()
        }
        // The radius in the picture's own points, from the points it is drawn at.
        let drawn = frame(for: shown.size).width
        let scaled = drawn > 0 ? radius * shown.image.size.width / drawn : radius
        let image = shown.image
        Task.detached(priority: .userInitiated) { [weak self] in
            let blurred = image.sd_blurredImage(withRadius: scaled) ?? image
            await self?.showBlurred(blurred, of: image, radius: radius)
        }
    }

    private func showBlurred(_ blurred: UIImage, of image: UIImage, radius: Double) {
        guard picture?.image === image, props.blurRadius == radius else { return }
        pictureView.image = tinted(blurred)
        finishRender()
    }

    private func finishRender() {
        let done = rendered
        rendered = nil
        done?()
    }

    // MARK: Placeholder

    private var blurhashSize: CGSize {
        let height = bounds.width > 0 ? (32 * bounds.height / bounds.width).rounded() : 32
        return CGSize(width: 32, height: min(max(height, 1), 128))
    }

    /// Shows `placeholder`, or else `blurhash`, until the picture loads.
    private func loadPlaceholder() {
        placeholderOperation?.cancel()
        placeholderOperation = nil
        if let placeholder = props.placeholder {
            guard let url = Pictures.url(placeholder) else {
                placeholderRequest = nil
                return setPlaceholder(nil, fills: false)
            }
            guard placeholderRequest != placeholder || placeholderPicture == nil else { return }
            placeholderRequest = placeholder
            setPlaceholder(nil, fills: false)
            placeholderOperation = SDWebImageManager.shared.loadImage(
                with: url, options: [.retryFailed],
                context: [.callbackQueue: SDCallbackQueue.main], progress: nil
            ) { @Sendable [weak self] image, _, _, _, finished, _ in
                guard finished, let image, let view = self else { return }
                Self.onMain {
                    guard view.props.placeholder == placeholder else { return }
                    view.setPlaceholder(image, fills: false)
                }
            }
        } else if let hash = props.blurhash {
            placeholderRequest = nil
            let size = blurhashSize
            placeholderSize = size
            Task.detached(priority: .userInitiated) { [weak self] in
                let image = BlurHash.image(
                    hash, width: Int(size.width), height: Int(size.height))
                await self?.showBlurHash(image, hash, size)
            }
        } else {
            placeholderRequest = nil
            setPlaceholder(nil, fills: false)
        }
    }

    private func showBlurHash(_ image: UIImage?, _ hash: String, _ size: CGSize) {
        guard props.placeholder == nil, props.blurhash == hash, placeholderSize == size else {
            return
        }
        setPlaceholder(image, fills: true)
    }

    private func setPlaceholder(_ image: UIImage?, fills: Bool) {
        placeholderPicture = image
        placeholderFills = fills
        if !fills { placeholderSize = nil }
        placeholderView.image = fills ? image : image.map(tinted)
        setNeedsLayout()
    }

    // MARK: Layout

    /// Where a picture of `size` points sits, as `contentFit` and `contentPosition` say.
    private func frame(for size: CGSize) -> CGRect {
        guard size.width > 0, size.height > 0 else { return bounds }
        let across = bounds.width / size.width
        let down = bounds.height / size.height
        let drawn: CGSize
        switch props.contentFit ?? .cover {
        case .cover: drawn = size.scaled(max(across, down))
        case .contain: drawn = size.scaled(min(across, down))
        case .fill: drawn = bounds.size
        case .none: drawn = size
        case .scaleDown: drawn = size.scaled(min(1, across, down))
        }
        let (horizontal, vertical): (CGFloat, CGFloat) =
            switch props.contentPosition ?? .center {
            case .center: (0.5, 0.5)
            case .top: (0.5, 0)
            case .bottom: (0.5, 1)
            case .left: (0, 0.5)
            case .right: (1, 0.5)
            case .topLeft: (0, 0)
            case .topRight: (1, 0)
            case .bottomLeft: (0, 1)
            case .bottomRight: (1, 1)
            }
        return CGRect(
            x: (bounds.width - drawn.width) * horizontal,
            y: (bounds.height - drawn.height) * vertical,
            width: drawn.width, height: drawn.height)
    }

    /// Runs `work` on the main thread: now when this is it, which keeps a memory hit in
    /// the same frame.
    nonisolated private static func onMain(_ work: @escaping @MainActor @Sendable () -> Void) {
        if Thread.isMainThread {
            MainActor.assumeIsolated(work)
        } else {
            DispatchQueue.main.async { MainActor.assumeIsolated(work) }
        }
    }
}

extension CGSize {
    fileprivate func scaled(_ factor: CGFloat) -> CGSize {
        CGSize(width: width * factor, height: height * factor)
    }
}
