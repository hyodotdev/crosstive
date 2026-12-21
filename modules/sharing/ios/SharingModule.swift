import LinkPresentation
import UIKit
import UniformTypeIdentifiers

/// The Swift implementation of the Sharing module.
final class SharingModule: SharingSpec {
    init() {}

    func share(content: ShareContent) async throws(SharingError) -> ShareResult {
        var shared = try Shared(content)
        try shared.nameFiles()
        return try await ShareSheet.show(shared, anchor: content.anchor)
    }

    func canShare(content: ShareContent) async -> Bool {
        (try? Shared(content)) != nil
    }
}

/// The content, checked: what `share` hands the share sheet.
private struct Shared: Sendable {
    let text: String?
    let url: URL?
    private(set) var files: [URL]
    let mimeType: String?
    let title: String?

    init(_ content: ShareContent) throws(SharingError) {
        text = content.text.flatMap { $0.isEmpty ? nil : $0 }
        title = content.title.flatMap { $0.isEmpty ? nil : $0 }
        mimeType = content.mimeType.flatMap { $0.isEmpty ? nil : $0.lowercased() }
        if let mimeType,
            mimeType.range(of: Self.mimeTypePattern, options: .regularExpression) == nil
        {
            throw .invalidContent(message: "`mimeType` is not a MIME type: \(mimeType)")
        }
        if let link = content.url, !link.isEmpty {
            guard let url = URL(string: link), url.scheme != nil else {
                throw .invalidContent(message: "`url` is not a URL: \(link)")
            }
            self.url = url
        } else {
            url = nil
        }
        var files: [URL] = []
        for uri in content.files ?? [] {
            guard let file = URL(string: uri), file.isFileURL else {
                throw .invalidContent(message: "\(uri) is not a file:// URI.")
            }
            let values = try? file.resourceValues(forKeys: [.isRegularFileKey])
            guard values?.isRegularFile == true else {
                throw .invalidContent(message: "\(uri) is not a file.")
            }
            files.append(file)
        }
        self.files = files
        guard text != nil || url != nil || !files.isEmpty else {
            throw .invalidContent(message: "Set `text`, `url`, or `files`.")
        }
    }

    /// A MIME type without parameters, as RFC 6838 names them.
    private static let mimeTypePattern =
        "^[a-z0-9][a-z0-9!#$&^_.+-]*/[a-z0-9][a-z0-9!#$&^_.+-]*$"

    /// Links each file whose name gives no type under a name with the extension of `mimeType`,
    /// since apps tell a shared file's type by its name. The next share removes the links.
    mutating func nameFiles() throws(SharingError) {
        guard let mimeType,
            let suffix = UTType(mimeType: mimeType)?.preferredFilenameExtension,
            files.contains(where: { !Self.isNamed($0) })
        else { return }
        let manager = FileManager.default
        let root = manager.urls(for: .cachesDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("crosstive-sharing")
        do {
            try? manager.removeItem(at: root)
            let share = root.appendingPathComponent(UUID().uuidString)
            for (index, file) in files.enumerated() where !Self.isNamed(file) {
                let folder = share.appendingPathComponent(String(index))
                try manager.createDirectory(at: folder, withIntermediateDirectories: true)
                let named = folder.appendingPathComponent(file.lastPathComponent)
                    .appendingPathExtension(suffix)
                do {
                    try manager.linkItem(at: file, to: named)
                } catch {
                    try manager.copyItem(at: file, to: named)
                }
                files[index] = named
            }
        } catch {
            throw .failed(message: error.localizedDescription)
        }
    }

    private static func isNamed(_ file: URL) -> Bool {
        UTType(filenameExtension: file.pathExtension).map { !$0.isDynamic } ?? false
    }

    /// The items in the order apps receive them. The first carries the title.
    @MainActor
    var items: [Any] {
        var items: [Any] = []
        if let text { items.append(text) }
        if let url { items.append(url) }
        items += files
        guard let title, let first = items.first else { return items }
        let metadata = LPLinkMetadata()
        metadata.title = title
        if let link = (first as? URL) ?? url {
            metadata.originalURL = link
            metadata.url = link
        }
        if let file = first as? URL, file.isFileURL,
            UTType(filenameExtension: file.pathExtension)?.conforms(to: .image) == true
        {
            metadata.iconProvider = NSItemProvider(contentsOf: file)
        }
        items[0] = TitledItem(value: first, title: title, metadata: metadata)
        return items
    }
}

/// An item that also gives the subject of an email and the header of the sheet.
private final class TitledItem: NSObject, UIActivityItemSource {
    private let value: Any
    private let title: String
    private let metadata: LPLinkMetadata

    init(value: Any, title: String, metadata: LPLinkMetadata) {
        self.value = value
        self.title = title
        self.metadata = metadata
    }

    func activityViewControllerPlaceholderItem(_: UIActivityViewController) -> Any {
        value
    }

    func activityViewController(
        _: UIActivityViewController, itemForActivityType _: UIActivity.ActivityType?
    ) -> Any? {
        value
    }

    func activityViewController(
        _: UIActivityViewController, subjectForActivityType _: UIActivity.ActivityType?
    ) -> String {
        title
    }

    func activityViewControllerLinkMetadata(_: UIActivityViewController) -> LPLinkMetadata? {
        metadata
    }
}

/// Shows `UIActivityViewController` and waits until it closes.
@MainActor
private enum ShareSheet {
    private static var isOpen = false

    private enum Closed: Sendable {
        case finished(target: String?, completed: Bool)
        case failed(String)
        case refused
    }

    /// How the sheet closed, given once. Dismissing a controller under the sheet takes it away
    /// without calling its handler, so a sheet released unanswered counts as dismissed.
    private final class Answer {
        private var continuation: CheckedContinuation<Closed, Never>?

        init(_ continuation: CheckedContinuation<Closed, Never>) {
            self.continuation = continuation
        }

        func give(_ closed: Closed) {
            continuation?.resume(returning: closed)
            continuation = nil
        }

        deinit { continuation?.resume(returning: .finished(target: nil, completed: false)) }
    }

    static func show(_ shared: Shared, anchor: ShareAnchor?) async throws(SharingError)
        -> ShareResult
    {
        guard !isOpen, let host = presenter(), let window = host.view.window else {
            throw .busy
        }
        isOpen = true
        defer { isOpen = false }
        let items = shared.items
        let closed: Closed = await withCheckedContinuation { continuation in
            // Made here, so only UIKit keeps the sheet, and its handler owns the answer: a sheet
            // released without calling the handler still settles.
            let answer = Answer(continuation)
            let sheet = UIActivityViewController(activityItems: items, applicationActivities: nil)
            if let popover = sheet.popoverPresentationController {
                // The anchor is in window points; with none, the popover sits mid-window with no arrow.
                let rect =
                    anchor.map { CGRect(x: $0.x, y: $0.y, width: $0.width, height: $0.height) }
                    ?? CGRect(x: window.bounds.midX, y: window.bounds.midY, width: 0, height: 0)
                popover.sourceView = host.view
                popover.sourceRect = host.view.convert(rect, from: window)
                if anchor == nil { popover.permittedArrowDirections = [] }
            }
            sheet.completionWithItemsHandler = { [weak sheet] type, completed, _, error in
                if let error {
                    answer.give(.failed(error.localizedDescription))
                } else {
                    answer.give(.finished(target: type?.rawValue, completed: completed))
                }
                sheet?.completionWithItemsHandler = nil
            }
            host.present(sheet, animated: true)
            // UIKit refuses to present over a controller that is presenting, and calls nothing.
            if host.presentedViewController !== sheet {
                answer.give(.refused)
                sheet.completionWithItemsHandler = nil
            }
        }
        switch closed {
        case .finished(let target, let completed):
            return ShareResult(completed: completed, target: target)
        case .failed(let message): throw .failed(message: message)
        case .refused: throw .busy
        }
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
