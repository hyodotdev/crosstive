import AVFoundation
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
                    group.addTask { (index, try await Self.copy(provider)) }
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
            guard let data = image.jpegData(compressionQuality: 0.9) else {
                throw CocoaError(.fileWriteUnknown)
            }
            try data.write(to: file)
            return Self.asset(
                file, kind: .image,
                size: image.size.applying(.init(scaleX: image.scale, y: image.scale)))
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
        case .video:
            let video = AVURLAsset(url: file)
            let duration = try await video.load(.duration)
            var size = CGSize.zero
            if let track = try await video.loadTracks(withMediaType: .video).first {
                let (natural, transform) = try await track.load(.naturalSize, .preferredTransform)
                size = natural.applying(transform)
            }
            return asset(file, kind: kind, size: size, durationMs: duration.seconds * 1000)
        }
    }

    private static func asset(_ file: URL, kind: AssetKind, size: CGSize, durationMs: Double? = nil)
        -> Asset
    {
        Asset(
            uri: file.absoluteString,
            kind: kind,
            width: UInt32(abs(size.width).rounded()),
            height: UInt32(abs(size.height).rounded()),
            durationMs: durationMs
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
        }
    }
}

/// Where a picker goes: on top of what the app shows now.
@MainActor
private func presenter() throws(ImagePickerError) -> UIViewController {
    let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
    let window = scenes.first { $0.activationState == .foregroundActive }?.keyWindow
    var controller = window?.rootViewController
    while let presented = controller?.presentedViewController { controller = presented }
    guard let controller, !controller.isBeingDismissed,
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

    static func results(filter: PHPickerFilter, limit: Int) async throws(ImagePickerError)
        -> [PHPickerResult]
    {
        let host = try presenter()
        var configuration = PHPickerConfiguration()
        configuration.filter = filter
        configuration.selectionLimit = limit
        configuration.selection = .ordered
        var refused = false
        let results = await withCheckedContinuation { continuation in
            // Made here, so only UIKit keeps the picker, which owns its delegate.
            let picker = PHPickerViewController(configuration: configuration)
            let delegate = PhotoPicker(continuation)
            picker.delegate = delegate
            picker.presentationController?.delegate = delegate
            objc_setAssociatedObject(picker, &associated, delegate, .OBJC_ASSOCIATION_RETAIN)
            refused = !present(picker, over: host)
        }
        if refused { throw .busy }
        return results
    }

    private init(_ continuation: CheckedContinuation<[PHPickerResult], Never>) {
        self.continuation = continuation
    }

    // The app dismissing a controller under the picker takes it away with no delegate call.
    deinit { continuation?.resume(returning: []) }

    func picker(_ picker: PHPickerViewController, didFinishPicking results: [PHPickerResult]) {
        // The app may show something of its own next, which needs the picker gone.
        picker.dismiss(animated: true) { self.finish(results) }
    }

    func presentationControllerDidDismiss(_: UIPresentationController) { finish([]) }

    private func finish(_ results: [PHPickerResult]) {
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

    static func image() async throws(ImagePickerError) -> UIImage? {
        let host = try presenter()
        var refused = false
        let image = await withCheckedContinuation { continuation in
            // Made here, so only UIKit keeps the picker, which owns its delegate.
            let picker = UIImagePickerController()
            picker.sourceType = .photoLibrary
            picker.allowsEditing = true
            let delegate = CropPicker(continuation)
            picker.delegate = delegate
            picker.presentationController?.delegate = delegate
            objc_setAssociatedObject(picker, &associated, delegate, .OBJC_ASSOCIATION_RETAIN)
            refused = !present(picker, over: host)
        }
        if refused { throw .busy }
        return image
    }

    private init(_ continuation: CheckedContinuation<UIImage?, Never>) {
        self.continuation = continuation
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
        continuation?.resume(returning: image)
        continuation = nil
    }
}

/// Presents `picker` over `host`, or returns `false` when UIKit refuses: it does over a controller
/// that is presenting, and calls nothing.
@MainActor
private func present(_ picker: UIViewController, over host: UIViewController) -> Bool {
    host.present(picker, animated: true)
    return host.presentedViewController === picker
}

/// A picker holds its delegate weakly, so it also owns it under this key.
@MainActor private var associated: UInt8 = 0
