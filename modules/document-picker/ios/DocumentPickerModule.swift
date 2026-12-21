import UIKit
import UniformTypeIdentifiers

/// The Swift implementation of the DocumentPicker module.
final class DocumentPickerModule: DocumentPickerSpec {
    init() {}

    func pick(options: PickOptions) async throws(DocumentPickerError) -> [PickedDocument] {
        var types: [UTType] = []
        for type in options.types ?? [] { types += try FileTypes.forPicking(type) }
        return try await Picker.pick(
            types: types.isEmpty ? FileTypes.everyFile : types,
            multiple: options.multiple == true,
            copy: options.copy ?? true
        )
    }

    func save(uri: String, options: SaveOptions) async throws(DocumentPickerError) -> Bool {
        guard let source = URL(string: uri), source.isFileURL,
            (try? source.resourceValues(forKeys: [.isRegularFileKey]))?.isRegularFile == true
        else { throw .invalidInput(message: "\(uri) is not a file:// URI of a file.") }
        var type: UTType?
        if let mimeType = options.mimeType { type = try FileTypes.forSaving(mimeType) }
        return try await Picker.save(source, name: options.name, type: type)
    }

    func javaScriptStopped() {
        DispatchQueue.main.async {
            MainActor.assumeIsolated { Picker.release() }
        }
    }
}

/// MIME types as iOS's file types.
private enum FileTypes {
    /// Files and document packages, such as a Pages document, but not folders.
    static let everyFile: [UTType] = [.data, .package]

    /// A MIME type without parameters, as RFC 6838 names them.
    private static let pattern = "^[a-z0-9][a-z0-9!#$&^_.+-]*/[a-z0-9][a-z0-9!#$&^_.+-]*$"

    /// The types a MIME type or a wildcard such as `image/*` stands for.
    static func forPicking(_ mimeType: String) throws(DocumentPickerError) -> [UTType] {
        let type = mimeType.trimmingCharacters(in: .whitespaces).lowercased()
        if type == "*/*" { return everyFile }
        if type.hasSuffix("/*") {
            switch type.dropLast(2) {
            case "image": return [.image]
            case "video": return [.movie]
            case "audio": return [.audio]
            case "text": return [.text]
            case "font": return [.font]
            case "model": return [.threeDContent]
            case "application": return [.data]
            default: throw .invalidInput(message: "iOS has no file type for `\(mimeType)`.")
            }
        }
        guard type.range(of: pattern, options: .regularExpression) != nil else {
            throw .invalidInput(message: "`\(mimeType)` is not a MIME type.")
        }
        // iOS makes up a type for a MIME type it does not know, which matches no file.
        guard let known = UTType(mimeType: type), !known.isDynamic else {
            throw .invalidInput(message: "iOS has no file type for `\(mimeType)`.")
        }
        return [known]
    }

    /// The type of a file to save, or `nil` for a MIME type iOS does not know.
    static func forSaving(_ mimeType: String) throws(DocumentPickerError) -> UTType? {
        let type = mimeType.trimmingCharacters(in: .whitespaces).lowercased()
        guard type.range(of: pattern, options: .regularExpression) != nil else {
            throw .invalidInput(message: "`\(mimeType)` is not a MIME type.")
        }
        return UTType(mimeType: type).flatMap { $0.isDynamic ? nil : $0 }
    }
}

/// Shows the system's file browser and keeps what the last pick returned.
@MainActor
private enum Picker {
    /// Files of the last pick made without a copy, readable until the next pick or a reload.
    private static var accessed: [URL] = []

    private static var caches: URL {
        FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
    }

    static func pick(types: [UTType], multiple: Bool, copy: Bool) async throws(DocumentPickerError)
        -> [PickedDocument]
    {
        let open = {
            let picker = UIDocumentPickerViewController(
                forOpeningContentTypes: types, asCopy: copy)
            picker.allowsMultipleSelection = multiple
            return picker
        }
        return try await Browser.show(open, cancelled: []) { urls in
            keep(multiple ? urls : Array(urls.prefix(1)), copied: copy)
        }
    }

    /// Removes the last pick's copies and access, then moves new copies in or opens originals.
    private static func keep(_ urls: [URL], copied: Bool) -> Result<
        [PickedDocument], DocumentPickerError
    > {
        release()
        let manager = FileManager.default
        let root = caches.appendingPathComponent("crosstive-document-picker", isDirectory: true)
        try? manager.removeItem(at: root)
        do {
            guard copied else { return .success(try urls.map(open)) }
            return .success(
                try urls.map { url in
                    let folder = root.appendingPathComponent(UUID().uuidString, isDirectory: true)
                    try manager.createDirectory(at: folder, withIntermediateDirectories: true)
                    let file = folder.appendingPathComponent(url.lastPathComponent)
                    // Copies arrive in tmp/, which the system may empty at any time.
                    try manager.moveItem(at: url, to: file)
                    return try describe(file)
                })
        } catch {
            release()
            try? manager.removeItem(at: root)
            return .failure(.failed(message: error.localizedDescription))
        }
    }

    /// The original file, which the app may read only while it holds access to it.
    private static func open(_ url: URL) throws -> PickedDocument {
        if url.startAccessingSecurityScopedResource() { accessed.append(url) }
        return try describe(url)
    }

    private static func describe(_ file: URL) throws -> PickedDocument {
        let values = try file.resourceValues(forKeys: [
            .fileSizeKey, .contentTypeKey, .contentModificationDateKey,
        ])
        return PickedDocument(
            uri: file.absoluteString,
            name: file.lastPathComponent,
            size: values.fileSize.map(Double.init),
            mimeType: values.contentType?.preferredMIMEType,
            modifiedAt: values.contentModificationDate.map { $0.timeIntervalSince1970 * 1000 }
        )
    }

    static func release() {
        for url in accessed { url.stopAccessingSecurityScopedResource() }
        accessed = []
    }

    static func save(_ source: URL, name: String?, type: UTType?) async throws(DocumentPickerError)
        -> Bool
    {
        let exported = try named(source, name: name, type: type)
        defer {
            if exported != source {
                try? FileManager.default.removeItem(at: exported.deletingLastPathComponent())
            }
        }
        let export = { UIDocumentPickerViewController(forExporting: [exported], asCopy: true) }
        return try await Browser.show(export, cancelled: false) { _ in .success(true) }
    }

    /// The file under the name to offer, linked or copied into its own folder when that differs.
    private static func named(_ source: URL, name: String?, type: UTType?)
        throws(DocumentPickerError)
        -> URL
    {
        var wanted =
            name.map { $0.replacingOccurrences(of: "/", with: "_") }
            .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
            .flatMap { $0.isEmpty ? nil : $0 } ?? source.lastPathComponent
        // Without `mimeType`, the source file's extension tells the type, as on Android.
        let suffix = type?.preferredFilenameExtension ?? source.pathExtension
        if (wanted as NSString).pathExtension.isEmpty, !suffix.isEmpty {
            wanted += ".\(suffix)"
        }
        guard wanted != source.lastPathComponent else { return source }
        let manager = FileManager.default
        let folder = caches.appendingPathComponent(
            "crosstive-document-picker-save", isDirectory: true
        )
        .appendingPathComponent(UUID().uuidString, isDirectory: true)
        let file = folder.appendingPathComponent(wanted)
        do {
            try manager.createDirectory(at: folder, withIntermediateDirectories: true)
            do {
                try manager.linkItem(at: source, to: file)
            } catch {
                try manager.copyItem(at: source, to: file)
            }
        } catch {
            try? manager.removeItem(at: folder)
            throw .failed(message: error.localizedDescription)
        }
        return file
    }
}

/// Presents one `UIDocumentPickerViewController` and waits until the user is done with it.
@MainActor
private final class Browser: NSObject, UIDocumentPickerDelegate,
    UIAdaptivePresentationControllerDelegate
{
    /// The browser on screen. The picker owns it, so it goes when the picker does.
    private static weak var current: Browser?
    private let answer: Answer

    private init(_ answer: Answer) {
        self.answer = answer
    }

    /// Runs `accept` on the chosen URLs before the delegate returns, while they still exist.
    /// `make` builds the picker inside, so nothing here keeps it after UIKit lets it go.
    static func show<T: Sendable>(
        _ make: () -> UIDocumentPickerViewController, cancelled: T,
        accept: @escaping ([URL]) -> Result<T, DocumentPickerError>
    ) async throws(DocumentPickerError) -> T {
        guard current == nil, let host = presenter() else { throw .busy }
        let result: Result<T, DocumentPickerError> = await withCheckedContinuation { continuation in
            let answer = Answer { urls in
                guard let urls else { return continuation.resume(returning: .failure(.busy)) }
                continuation.resume(returning: urls.isEmpty ? .success(cancelled) : accept(urls))
            }
            let picker = make()
            let browser = Browser(answer)
            picker.delegate = browser
            picker.presentationController?.delegate = browser
            objc_setAssociatedObject(picker, &owned, browser, .OBJC_ASSOCIATION_RETAIN)
            current = browser
            host.present(picker, animated: true)
            // UIKit refuses to present over a controller that is presenting, and calls nothing.
            if host.presentedViewController !== picker {
                current = nil
                answer.give(nil)
            }
        }
        switch result {
        case .success(let value): return value
        case .failure(let error): throw error
        }
    }

    func documentPicker(_: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        finish(urls)
    }

    func documentPickerWasCancelled(_: UIDocumentPickerViewController) { finish([]) }

    /// The user swiped the browser away.
    func presentationControllerDidDismiss(_: UIPresentationController) { finish([]) }

    private func finish(_ urls: [URL]) {
        if Self.current === self { Self.current = nil }
        answer.give(urls)
    }

    /// The controller on top of what the foreground scene shows.
    private static func presenter() -> UIViewController? {
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        let window = scenes.first { $0.activationState == .foregroundActive }?.keyWindow
        var controller = window?.rootViewController
        while let presented = controller?.presentedViewController { controller = presented }
        guard let controller, !controller.isBeingDismissed else { return nil }
        return controller
    }
}

/// The user's answer, given once: the URLs (none for a cancel), or `nil` when UIKit refused to
/// present. Dismissing a controller under the picker takes the picker away with no delegate call,
/// so a picker released without an answer counts as a cancel.
private final class Answer {
    private var reply: (([URL]?) -> Void)?

    init(_ reply: @escaping ([URL]?) -> Void) {
        self.reply = reply
    }

    func give(_ urls: [URL]?) {
        reply?(urls)
        reply = nil
    }

    deinit { reply?([]) }
}

/// A picker holds its delegate weakly, so it also owns it under this key.
@MainActor private var owned: UInt8 = 0
