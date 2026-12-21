import Foundation
import Photos
import UIKit

/// The Swift implementation of the MediaLibrary module.
final class MediaLibraryModule: MediaLibrarySpec {
    private let thumbnails = FileManager.default.temporaryDirectory
        .appendingPathComponent("crosstive-thumbnails", isDirectory: true)

    func requestPermission() async throws(MediaLibraryError) -> PhotoAccess {
        Self.access(await PHPhotoLibrary.requestAuthorization(for: .readWrite))
    }

    func photos(offset: UInt32, limit: UInt32) async throws(MediaLibraryError) -> [Photo] {
        // Later calls of the module do not wait for this work.
        await Task.yield()
        try Self.requireAccess()
        let options = PHFetchOptions()
        options.sortDescriptors = [NSSortDescriptor(key: "creationDate", ascending: false)]
        let assets = PHAsset.fetchAssets(with: .image, options: options)
        let start = Int(offset)
        let end = min(assets.count, start + Int(limit))
        guard start < end else { return [] }
        return assets.objects(at: IndexSet(start..<end)).map { asset in
            Photo(
                id: asset.localIdentifier,
                width: UInt32(asset.pixelWidth),
                height: UInt32(asset.pixelHeight),
                created: asset.creationDate?.timeIntervalSince1970 ?? 0
            )
        }
    }

    func thumbnail(id: String, size: UInt32) async throws(MediaLibraryError) -> String {
        // Later calls of the module do not wait for this work.
        await Task.yield()
        try Self.requireAccess()
        guard let asset = PHAsset.fetchAssets(withLocalIdentifiers: [id], options: nil).firstObject
        else {
            throw .notFound
        }
        // Identifiers hold `/`, which a file name cannot.
        let name = id.replacingOccurrences(of: "/", with: "_")
        let file = thumbnails.appendingPathComponent("\(name)-\(size).jpg")
        if FileManager.default.fileExists(atPath: file.path) {
            return file.absoluteString
        }
        let options = PHImageRequestOptions()
        options.deliveryMode = .highQualityFormat
        options.resizeMode = .exact
        options.isNetworkAccessAllowed = true
        let image: UIImage? = await withCheckedContinuation { continuation in
            PHImageManager.default().requestImage(
                for: asset,
                targetSize: CGSize(width: Int(size), height: Int(size)),
                contentMode: .aspectFit,
                options: options
            ) { image, _ in
                continuation.resume(returning: image)
            }
        }
        guard let data = image?.jpegData(compressionQuality: 0.85) else {
            throw .failed(message: "The photo could not be read.")
        }
        do {
            try FileManager.default.createDirectory(
                at: thumbnails, withIntermediateDirectories: true)
            try data.write(to: file, options: .atomic)
        } catch {
            throw .failed(message: error.localizedDescription)
        }
        return file.absoluteString
    }

    private static func access(_ status: PHAuthorizationStatus) -> PhotoAccess {
        switch status {
        case .authorized: .granted
        case .limited: .limited
        default: .denied
        }
    }

    private static func requireAccess() throws(MediaLibraryError) {
        if access(PHPhotoLibrary.authorizationStatus(for: .readWrite)) == .denied {
            throw .permissionDenied
        }
    }
}
