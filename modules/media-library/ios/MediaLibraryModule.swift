import AVFoundation
import Foundation
import ImageIO
import Photos
import UIKit
import UniformTypeIdentifiers

/// The Swift implementation of the MediaLibrary module.
final class MediaLibraryModule: MediaLibrarySpec {
    private let thumbnails = FileManager.default.temporaryDirectory
        .appendingPathComponent("crosstive-thumbnails", isDirectory: true)

    func requestPermission() async throws(MediaLibraryError) -> MediaLibraryPermission {
        Self.access(await PHPhotoLibrary.requestAuthorization(for: .readWrite))
    }

    func permission() async -> MediaLibraryPermission {
        Self.access(PHPhotoLibrary.authorizationStatus(for: .readWrite))
    }

    func photos(options: PageOptions) async throws(MediaLibraryError) -> [Photo] {
        // Later calls of the module do not wait for this work.
        await Task.yield()
        return try Self.newest(.image, options).map { asset in
            Photo(
                id: asset.localIdentifier,
                width: UInt32(asset.pixelWidth),
                height: UInt32(asset.pixelHeight),
                createdAt: asset.creationDate.map { $0.timeIntervalSince1970 * 1000 }
            )
        }
    }

    func videos(options: PageOptions) async throws(MediaLibraryError) -> [LibraryVideo] {
        // Later calls of the module do not wait for this work.
        await Task.yield()
        return try Self.newest(.video, options).map { asset in
            LibraryVideo(
                id: asset.localIdentifier,
                width: UInt32(asset.pixelWidth),
                height: UInt32(asset.pixelHeight),
                createdAt: asset.creationDate.map { $0.timeIntervalSince1970 * 1000 },
                durationMs: (asset.duration * 1000).rounded()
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
        let folder = thumbnails.appendingPathComponent(
            id.replacingOccurrences(of: "/", with: "_"), isDirectory: true)
        // The user may edit a photo, which keeps its identifier.
        let version = Int((asset.modificationDate?.timeIntervalSince1970 ?? 0) * 1000)
        let file = folder.appendingPathComponent("\(version)-\(size).jpg")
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
            throw .unreadable
        }
        do {
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            for old in try FileManager.default.contentsOfDirectory(atPath: folder.path)
            where !old.hasPrefix("\(version)-") {
                try? FileManager.default.removeItem(at: folder.appendingPathComponent(old))
            }
            try data.write(to: file, options: .atomic)
        } catch {
            throw .failed(message: error.localizedDescription)
        }
        return file.absoluteString
    }

    #if os(iOS)
        func save(uri: String, options: SaveOptions) async throws(MediaLibraryError) -> String {
            // The file first: a wrong one is no reason to ask the user.
            guard let source = URL(string: uri), source.isFileURL,
                let media = await SavedMedia(source)
            else { throw .unreadable }
            defer { media.removeCopy() }
            let album = options.album?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
            // Photos opens and creates albums only for an app that may read the whole library.
            let access = await PHPhotoLibrary.requestAuthorization(
                for: album.isEmpty ? .addOnly : .readWrite)
            guard access == .authorized || (access == .limited && album.isEmpty) else {
                throw .permissionDenied
            }
            let added = AddedAsset()
            do {
                try await PHPhotoLibrary.shared().performChanges {
                    let request = PHAssetCreationRequest.forAsset()
                    let options = PHAssetResourceCreationOptions()
                    options.originalFilename = media.name
                    if #available(iOS 26.0, *) {
                        options.contentType = media.type
                    } else {
                        options.uniformTypeIdentifier = media.type.identifier
                    }
                    request.addResource(
                        with: media.isVideo ? .video : .photo, fileURL: media.file,
                        options: options)
                    guard let asset = request.placeholderForCreatedAsset else { return }
                    added.id = asset.localIdentifier
                    if !album.isEmpty {
                        Self.openAlbum(album).addAssets([asset] as NSArray)
                    }
                }
            } catch let error as PHPhotosError {
                switch error.code {
                case .invalidResource: throw .unreadable
                case .accessUserDenied, .accessRestricted: throw .permissionDenied
                default: throw .failed(message: error.localizedDescription)
                }
            } catch {
                throw .failed(message: error.localizedDescription)
            }
            guard let id = added.id else {
                throw .failed(message: "The photo library returned no identifier.")
            }
            return id
        }

        func remove(ids: [String]) async throws(MediaLibraryError) -> Bool {
            // Later calls of the module do not wait for this work.
            await Task.yield()
            try Self.requireAccess()
            let assets = PHAsset.fetchAssets(withLocalIdentifiers: ids, options: nil)
            guard assets.count == Set(ids).count else { throw .notFound }
            if ids.isEmpty { return true }
            // Photos raises an exception, which Swift cannot catch, for one that must stay.
            let found = assets.objects(at: IndexSet(0..<assets.count))
            guard found.allSatisfy({ $0.canPerform(.delete) }) else {
                throw .failed(message: "The photo library does not let an app delete one of these.")
            }
            do {
                try await PHPhotoLibrary.shared().performChanges {
                    PHAssetChangeRequest.deleteAssets(
                        PHAsset.fetchAssets(withLocalIdentifiers: ids, options: nil))
                }
                return true
            } catch let error as PHPhotosError where error.code == .userCancelled {
                return false
            } catch {
                throw .failed(message: error.localizedDescription)
            }
        }

        /// Runs inside a change, so two saves at once do not create the album twice.
        private static func openAlbum(_ name: String) -> PHAssetCollectionChangeRequest {
            let options = PHFetchOptions()
            options.predicate = NSPredicate(format: "title = %@", name)
            let albums = PHAssetCollection.fetchAssetCollections(
                with: .album, subtype: .albumRegular, options: options)
            // Photos raises an exception for an album that takes nothing, such as a synced one.
            let open = albums.objects(at: IndexSet(0..<albums.count))
                .first { $0.canPerform(.addContent) }
            return open.flatMap { PHAssetCollectionChangeRequest(for: $0) }
                ?? .creationRequestForAssetCollection(withTitle: name)
        }
    #endif

    /// A page of the photos or the videos, newest first.
    private static func newest(
        _ type: PHAssetMediaType, _ page: PageOptions
    ) throws(MediaLibraryError) -> [PHAsset] {
        try requireAccess()
        let options = PHFetchOptions()
        options.sortDescriptors = [NSSortDescriptor(key: "creationDate", ascending: false)]
        let assets = PHAsset.fetchAssets(with: type, options: options)
        let start = Int(page.offset ?? 0)
        let end = min(assets.count, start + Int(page.limit ?? 50))
        guard start < end else { return [] }
        return assets.objects(at: IndexSet(start..<end))
    }

    private static func access(_ status: PHAuthorizationStatus) -> MediaLibraryPermission {
        switch status {
        case .authorized: .granted
        case .limited: .limited
        case .notDetermined: .notAsked
        default: .denied
        }
    }

    private static func requireAccess() throws(MediaLibraryError) {
        let access = access(PHPhotoLibrary.authorizationStatus(for: .readWrite))
        guard access == .granted || access == .limited else { throw .permissionDenied }
    }
}

#if os(iOS)
    /// Carries the identifier out of the change block, which has ended before anyone reads it.
    private final class AddedAsset: @unchecked Sendable {
        var id: String?
    }

    /// A photo or a video as its content says, whatever its name ends with.
    private struct SavedMedia: Sendable {
        let file: URL
        let type: UTType
        let isVideo: Bool
        /// The name the library shows, with the extension of the content.
        let name: String
        /// A second name for the file, for a video whose own name hides what it is.
        private let copy: URL?

        /// `nil` for a file that is neither, or that cannot be read.
        init?(_ source: URL) async {
            let base = source.deletingPathExtension().lastPathComponent
            if let picture = Self.picture(source) {
                file = source
                type = picture
                isVideo = false
                copy = nil
            } else {
                guard let movie = Self.movie(source) else { return nil }
                var renamed: URL?
                // AVFoundation goes by the extension.
                if UTType(filenameExtension: source.pathExtension) != movie {
                    guard let link = Self.link(source, as: movie) else { return nil }
                    renamed = link
                }
                let video = AVURLAsset(url: renamed ?? source)
                guard let tracks = try? await video.loadTracks(withMediaType: .video),
                    !tracks.isEmpty
                else {
                    if let renamed { try? FileManager.default.removeItem(at: renamed) }
                    return nil
                }
                file = renamed ?? source
                type = movie
                isVideo = true
                copy = renamed
            }
            name = type.preferredFilenameExtension.map { "\(base).\($0)" } ?? base
        }

        func removeCopy() {
            if let copy { try? FileManager.default.removeItem(at: copy) }
        }

        private static func picture(_ file: URL) -> UTType? {
            guard let source = CGImageSourceCreateWithURL(file as CFURL, nil),
                let type = CGImageSourceGetType(source).flatMap({ UTType($0 as String) }),
                type.conforms(to: .image),
                let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil)
                    as? [CFString: Any],
                properties[kCGImagePropertyPixelWidth] != nil
            else { return nil }
            return type
        }

        /// What the first box of the file says. Only older QuickTime files start with another one.
        private static func movie(_ file: URL) -> UTType? {
            guard let handle = try? FileHandle(forReadingFrom: file) else { return nil }
            defer { try? handle.close() }
            guard let head = try? handle.read(upToCount: 12), head.count == 12 else { return nil }
            switch String(decoding: head[4..<8], as: UTF8.self) {
            case "ftyp":
                return head[8..<12].elementsEqual("qt  ".utf8) ? .quickTimeMovie : .mpeg4Movie
            case "moov", "mdat", "wide", "free", "skip": return .quickTimeMovie
            default: return nil
            }
        }

        private static func link(_ file: URL, as type: UTType) -> URL? {
            let manager = FileManager.default
            let link = manager.temporaryDirectory
                .appendingPathComponent("crosstive-save-\(UUID().uuidString)")
                .appendingPathExtension(for: type)
            if (try? manager.linkItem(at: file, to: link)) != nil { return link }
            return (try? manager.copyItem(at: file, to: link)) == nil ? nil : link
        }
    }
#endif
