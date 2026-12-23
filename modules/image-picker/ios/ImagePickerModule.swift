import AVFoundation
import CrosstiveRuntime
import ImageIO
import PhotosUI
import UIKit
import UniformTypeIdentifiers

/// The Swift implementation of the ImagePicker module.
final class ImagePickerModule: ImagePickerSpec {
    init() {}

    func pick(media: PickedMedia, limit: UInt32) async throws(ImagePickerError) -> [Asset] {
        let results = try await PhotoPicker.results(filter: media.filter, limit: Int(limit))
        return try await Self.reporting {
            // Copying at once, so a slow download from iCloud does not hold up the others.
            try await withThrowingTaskGroup(of: (Int, Asset).self) { group in
                for (index, result) in results.enumerated() {
                    let provider = result.itemProvider
                    group.addTask {
                        media == .livePhotos
                            ? (index, try await Self.copyLivePhoto(provider))
                            : (index, try await Self.copy(provider))
                    }
                }
                var assets: [(Int, Asset)] = []
                for try await asset in group { assets.append(asset) }
                return assets.sorted { $0.0 < $1.0 }.map(\.1)
            }
        }
    }

    func pickCropped(aspect: Aspect) async throws(ImagePickerError) -> Asset? {
        guard let image = try await CropPicker.image() else { return nil }
        return try await Self.reporting {
            let file = try Self.newFile(extension: "jpg")
            let square = Self.square(image)
            guard let data = square.jpegData(compressionQuality: 0.9) else {
                throw CocoaError(.fileWriteUnknown)
            }
            try data.write(to: file)
            return Self.asset(file, kind: .image, size: square.size)
        }
    }

    /// The middle of `image`, one pixel per point. The system's screen returns a photo the user did
    /// not enlarge with its own shape, not with the square it showed.
    private static func square(_ image: UIImage) -> UIImage {
        let width = image.size.width * image.scale
        let height = image.size.height * image.scale
        let side = min(width, height).rounded(.down)
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        format.opaque = true
        return UIGraphicsImageRenderer(size: CGSize(width: side, height: side), format: format)
            .image { _ in
                let origin = CGPoint(x: (side - width) / 2, y: (side - height) / 2)
                image.draw(in: CGRect(origin: origin, size: CGSize(width: width, height: height)))
            }
    }

    func capture(options: CaptureOptions) async throws(ImagePickerError) -> Asset? {
        let shot = try await Camera.shot(
            kind: options.kind ?? .image, front: options.front == true,
            seconds: options.maxSeconds.flatMap { $0 == 0 ? nil : TimeInterval($0) })
        guard let shot else { return nil }
        return try await Self.reporting {
            switch shot {
            case .photo(let photo):
                let file = try Self.newFile(extension: "jpg")
                try photo.write(to: file)
                return Self.asset(file, kind: .image, size: try Self.imageSize(file))
            case .video(let recorded):
                let file = try Self.newFile(extension: recorded.pathExtension)
                try FileManager.default.moveItem(at: recorded, to: file)
                return try await Self.video(file)
            }
        }
    }

    private static func reporting<T>(_ work: () async throws -> T) async throws(ImagePickerError)
        -> T
    {
        do {
            return try await work()
        } catch {
            throw .failed(message: error.localizedDescription)
        }
    }

    private static func copy(_ provider: NSItemProvider) async throws -> Asset {
        // A Live Photo offers both; it is a photo.
        let kind: AssetKind =
            provider.hasItemConformingToTypeIdentifier(UTType.image.identifier) ? .image : .video
        let type = kind == .image ? UTType.image : UTType.movie
        let file: URL = try await withCheckedThrowingContinuation { continuation in
            _ = provider.loadFileRepresentation(forTypeIdentifier: type.identifier) {
                source, error in
                // The system deletes the source when this closure returns.
                continuation.resume(
                    with: Result {
                        guard let source else { throw error ?? CocoaError(.fileReadUnknown) }
                        let file = try newFile(extension: source.pathExtension)
                        try FileManager.default.copyItem(at: source, to: file)
                        return file
                    })
            }
        }
        switch kind {
        case .image: return asset(file, kind: kind, size: try imageSize(file))
        case .video: return try await video(file)
        }
    }

    /// The two files of a Live Photo, unchanged, so they still belong together.
    private static func copyLivePhoto(_ provider: NSItemProvider) async throws -> Asset {
        let parts = try await withCheckedThrowingContinuation {
            (continuation: CheckedContinuation<LivePhotoParts, Error>) in
            _ = provider.loadObject(ofClass: PHLivePhoto.self) { object, error in
                continuation.resume(
                    with: Result {
                        guard let object = object as? PHLivePhoto,
                            let parts = LivePhotoParts(object)
                        else { throw error ?? CocoaError(.fileReadUnknown) }
                        return parts
                    })
            }
        }
        let photo = try await write(parts.photo)
        let video = try await write(parts.video)
        return asset(photo, kind: .image, size: try imageSize(photo), video: video)
    }

    private static func write(_ part: PHAssetResource) async throws -> URL {
        let type: UTType?
        if #available(iOS 26, *) {
            type = part.contentType
        } else {
            type = UTType(part.uniformTypeIdentifier)
        }
        let file = try newFile(extension: type?.preferredFilenameExtension ?? "")
        try await PHAssetResourceManager.default().writeData(for: part, toFile: file, options: nil)
        return file
    }

    private static func video(_ file: URL) async throws -> Asset {
        let video = AVURLAsset(url: file)
        let duration = try await video.load(.duration)
        var size = CGSize.zero
        if let track = try await video.loadTracks(withMediaType: .video).first {
            let (natural, transform) = try await track.load(.naturalSize, .preferredTransform)
            size = natural.applying(transform)
        }
        return asset(file, kind: .video, size: size, durationMs: duration.seconds * 1000)
    }

    private static func asset(
        _ file: URL, kind: AssetKind, size: CGSize, durationMs: Double? = nil, video: URL? = nil
    ) -> Asset {
        Asset(
            uri: file.absoluteString,
            kind: kind,
            width: UInt32(abs(size.width).rounded()),
            height: UInt32(abs(size.height).rounded()),
            durationMs: durationMs,
            videoUri: video?.absoluteString
        )
    }

    /// The size as shown: the file stores it before the photo is turned upright.
    private static func imageSize(_ file: URL) throws -> CGSize {
        guard let source = CGImageSourceCreateWithURL(file as CFURL, nil),
            let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
            let width = properties[kCGImagePropertyPixelWidth] as? CGFloat,
            let height = properties[kCGImagePropertyPixelHeight] as? CGFloat
        else { throw CocoaError(.fileReadCorruptFile) }
        let turned = (properties[kCGImagePropertyOrientation] as? UInt32 ?? 1) > 4
        return turned ? CGSize(width: height, height: width) : CGSize(width: width, height: height)
    }

    private static func newFile(extension: String) throws -> URL {
        let directory = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("crosstive-image-picker")
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        return directory.appendingPathComponent(UUID().uuidString).appendingPathExtension(
            `extension`)
    }
}

extension PickedMedia {
    fileprivate var filter: PHPickerFilter {
        switch self {
        case .images: .images
        case .videos: .videos
        case .imagesAndVideos: .any(of: [.images, .videos])
        case .livePhotos: .livePhotos
        }
    }
}

/// The photo and the video of a Live Photo.
private struct LivePhotoParts: @unchecked Sendable {
    let photo: PHAssetResource
    let video: PHAssetResource

    init?(_ livePhoto: PHLivePhoto) {
        let parts = PHAssetResource.assetResources(for: livePhoto)
        guard let photo = parts.first(where: { $0.type == .photo }),
            let video = parts.first(where: { $0.type == .pairedVideo })
        else { return nil }
        self.photo = photo
        self.video = video
    }
}

/// Where a picker goes: on top of what the app shows now.
@MainActor
private func presenter() throws(ImagePickerError) -> UIViewController {
    guard let controller = AppScreen.top,
        !(controller is PHPickerViewController), !(controller is UIImagePickerController)
    else { throw .busy }
    return controller
}

/// Waits for the system's photo picker.
@MainActor
private final class PhotoPicker: NSObject, PHPickerViewControllerDelegate,
    UIAdaptivePresentationControllerDelegate
{
    private var continuation: CheckedContinuation<[PHPickerResult], Never>?
    private let shown: Shown

    static func results(filter: PHPickerFilter, limit: Int) async throws(ImagePickerError)
        -> [PHPickerResult]
    {
        let host = try presenter()
        var configuration = PHPickerConfiguration()
        configuration.filter = filter
        configuration.selectionLimit = limit
        configuration.selection = .ordered
        let shown = Shown()
        let results = await withCheckedContinuation { continuation in
            // Made here, so only UIKit keeps the picker, which owns its delegate.
            let picker = PHPickerViewController(configuration: configuration)
            let delegate = PhotoPicker(continuation, shown)
            picker.delegate = delegate
            picker.presentationController?.delegate = delegate
            objc_setAssociatedObject(picker, &associated, delegate, .OBJC_ASSOCIATION_RETAIN)
            host.present(picker, animated: true) { shown.value = true }
        }
        guard shown.value else { throw .busy }
        return results
    }

    private init(_ continuation: CheckedContinuation<[PHPickerResult], Never>, _ shown: Shown) {
        self.continuation = continuation
        self.shown = shown
    }

    // The app dismissing a controller under the picker takes it away with no delegate call.
    deinit { continuation?.resume(returning: []) }

    func picker(_ picker: PHPickerViewController, didFinishPicking results: [PHPickerResult]) {
        // The app may show something of its own next, which needs the picker gone.
        picker.dismiss(animated: true) { self.finish(results) }
    }

    func presentationControllerDidDismiss(_: UIPresentationController) { finish([]) }

    private func finish(_ results: [PHPickerResult]) {
        shown.value = true
        continuation?.resume(returning: results)
        continuation = nil
    }
}

/// Waits for the system's picker that also crops.
@MainActor
private final class CropPicker: NSObject, UIImagePickerControllerDelegate,
    UINavigationControllerDelegate,
    UIAdaptivePresentationControllerDelegate
{
    private var continuation: CheckedContinuation<UIImage?, Never>?
    private let shown: Shown

    static func image() async throws(ImagePickerError) -> UIImage? {
        let host = try presenter()
        let shown = Shown()
        let image = await withCheckedContinuation { continuation in
            // Made here, so only UIKit keeps the picker, which owns its delegate.
            let picker = UIImagePickerController()
            picker.sourceType = .photoLibrary
            picker.allowsEditing = true
            let delegate = CropPicker(continuation, shown)
            picker.delegate = delegate
            picker.presentationController?.delegate = delegate
            objc_setAssociatedObject(picker, &associated, delegate, .OBJC_ASSOCIATION_RETAIN)
            host.present(picker, animated: true) { shown.value = true }
        }
        guard shown.value else { throw .busy }
        return image
    }

    private init(_ continuation: CheckedContinuation<UIImage?, Never>, _ shown: Shown) {
        self.continuation = continuation
        self.shown = shown
    }

    // The app dismissing a controller under the picker takes it away with no delegate call.
    deinit { continuation?.resume(returning: nil) }

    func imagePickerController(
        _ picker: UIImagePickerController,
        didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]
    ) {
        let image = (info[.editedImage] ?? info[.originalImage]) as? UIImage
        picker.dismiss(animated: true) { self.finish(image) }
    }

    func imagePickerControllerDidCancel(_ picker: UIImagePickerController) {
        picker.dismiss(animated: true) { self.finish(nil) }
    }

    func presentationControllerDidDismiss(_: UIPresentationController) { finish(nil) }

    private func finish(_ image: UIImage?) {
        shown.value = true
        continuation?.resume(returning: image)
        continuation = nil
    }
}

/// What the camera returned.
private enum Shot: Sendable {
    case photo(Photo)
    /// A file of the system's, which may go at any time.
    case video(URL)
}

/// A photo with what the camera noted about it. Nothing changes it after the camera made it.
private struct Photo: @unchecked Sendable {
    let image: UIImage
    let metadata: [String: Any]

    /// Writes a JPEG that keeps the date and the camera's settings.
    func write(to file: URL) throws {
        guard let picture = image.cgImage,
            let output = CGImageDestinationCreateWithURL(
                file as CFURL, UTType.jpeg.identifier as CFString, 1, nil)
        else { throw CocoaError(.fileWriteUnknown) }
        var properties = metadata
        properties[kCGImagePropertyOrientation as String] = orientation.rawValue
        properties[kCGImageDestinationLossyCompressionQuality as String] = 0.9
        CGImageDestinationAddImage(output, picture, properties as CFDictionary)
        guard CGImageDestinationFinalize(output) else { throw CocoaError(.fileWriteUnknown) }
    }

    /// How the pixels are turned, as a file stores it.
    private var orientation: CGImagePropertyOrientation {
        switch image.imageOrientation {
        case .down: .down
        case .left: .left
        case .right: .right
        case .upMirrored: .upMirrored
        case .downMirrored: .downMirrored
        case .leftMirrored: .leftMirrored
        case .rightMirrored: .rightMirrored
        default: .up
        }
    }
}

/// Waits for the system's camera.
@MainActor
private final class Camera: NSObject, UIImagePickerControllerDelegate,
    UINavigationControllerDelegate
{
    private enum Answer: Sendable {
        case shot(Shot?)
        case failed
    }

    private var continuation: CheckedContinuation<Answer, Never>?
    private let shown: Shown

    static func shot(kind: AssetKind, front: Bool, seconds: TimeInterval?)
        async throws(ImagePickerError) -> Shot?
    {
        let type = kind == .video ? UTType.movie.identifier : UTType.image.identifier
        guard UIImagePickerController.isSourceTypeAvailable(.camera),
            UIImagePickerController.availableMediaTypes(for: .camera)?.contains(type) == true
        else { throw .unavailable }
        var host = try presenter()
        if AVCaptureDevice.authorizationStatus(for: .video) == .notDetermined {
            _ = await AVCaptureDevice.requestAccess(for: .video)
            host = try await presenterAfterPrompt()
        }
        // The camera would open and stay black.
        guard AVCaptureDevice.authorizationStatus(for: .video) == .authorized else {
            throw .permissionDenied
        }
        let shown = Shown()
        let answer = await withCheckedContinuation { continuation in
            // Made here, so only UIKit keeps the camera, which owns its delegate.
            let picker = UIImagePickerController()
            picker.sourceType = .camera
            picker.mediaTypes = [type]
            picker.cameraCaptureMode = kind == .video ? .video : .photo
            if front, UIImagePickerController.isCameraDeviceAvailable(.front) {
                picker.cameraDevice = .front
            }
            picker.videoQuality = .typeHigh
            if let seconds { picker.videoMaximumDuration = seconds }
            let delegate = Camera(continuation, shown)
            picker.delegate = delegate
            objc_setAssociatedObject(picker, &associated, delegate, .OBJC_ASSOCIATION_RETAIN)
            host.present(picker, animated: true) { shown.value = true }
        }
        guard shown.value else { throw .busy }
        switch answer {
        case .shot(let shot): return shot
        case .failed: throw .failed(message: "The camera returned nothing that can be read.")
        }
    }

    /// The app is not active until the system's question is gone, a moment after the answer.
    private static func presenterAfterPrompt() async throws(ImagePickerError) -> UIViewController {
        for _ in 0..<20 {
            if let host = try? presenter() { return host }
            try? await Task.sleep(nanoseconds: 100_000_000)
        }
        return try presenter()
    }

    private init(_ continuation: CheckedContinuation<Answer, Never>, _ shown: Shown) {
        self.continuation = continuation
        self.shown = shown
    }

    // The app dismissing a controller under the camera takes it away with no delegate call.
    deinit { continuation?.resume(returning: .shot(nil)) }

    func imagePickerController(
        _ picker: UIImagePickerController,
        didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]
    ) {
        let answer: Answer
        if let video = info[.mediaURL] as? URL {
            answer = .shot(.video(video))
        } else if let image = info[.originalImage] as? UIImage {
            let metadata = info[.mediaMetadata] as? [String: Any] ?? [:]
            answer = .shot(.photo(Photo(image: image, metadata: metadata)))
        } else {
            answer = .failed
        }
        picker.dismiss(animated: true) { self.finish(answer) }
    }

    func imagePickerControllerDidCancel(_ picker: UIImagePickerController) {
        picker.dismiss(animated: true) { self.finish(.shot(nil)) }
    }

    private func finish(_ answer: Answer) {
        shown.value = true
        continuation?.resume(returning: answer)
        continuation = nil
    }
}

/// Whether a picker got on screen, which its first answer also proves. UIKit refuses to present
/// over a controller that is presenting, and then only releases the picker, whose delegate settles
/// the call. `presentedViewController` cannot tell: iOS presents these pickers only after their
/// content loads.
@MainActor
private final class Shown {
    var value = false
}

/// A picker holds its delegate weakly, so it also owns it under this key.
@MainActor private var associated: UInt8 = 0
