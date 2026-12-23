import UIKit
import UniformTypeIdentifiers
import notify

/// What the share sheet shows for the app: a spinner while it copies what is
/// shared to where the app finds it. Then it opens the app.
@objc(ShareViewController)
final class ShareViewController: UIViewController {
    private var started = false

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground
        let spinner = UIActivityIndicatorView(style: .large)
        spinner.startAnimating()
        spinner.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(spinner)
        NSLayoutConstraint.activate([
            spinner.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            spinner.centerYAnchor.constraint(equalTo: view.centerYAnchor),
        ])
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        guard !started else { return }
        started = true
        Task {
            do {
                try await store()
                if let name = StoredShare.notification { notify_post(name) }
                openApp()
                extensionContext?.completeRequest(returningItems: nil)
            } catch {
                extensionContext?.cancelRequest(withError: error)
            }
        }
    }

    private func store() async throws {
        guard let directory = StoredShare.directory() else { throw CocoaError(.fileNoSuchFile) }
        let folder = directory.appendingPathComponent(UUID().uuidString, isDirectory: true)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        var share = StoredShare()
        let items = extensionContext?.inputItems.compactMap { $0 as? NSExtensionItem } ?? []
        for item in items {
            for provider in item.attachments ?? [] {
                await add(provider, to: &share, in: folder)
            }
            let content = item.attributedTitle?.string ?? item.attributedContentText?.string
            // A shared text is also the content of its item.
            if share.title == nil, let content, !content.isEmpty, content != share.text {
                share.title = content
            }
        }
        guard !share.isEmpty else { throw CocoaError(.fileReadUnsupportedScheme) }
        let record = try JSONEncoder().encode(share)
        try record.write(
            to: folder.appendingPathComponent(StoredShare.record), options: .atomic)
    }

    private func add(_ provider: NSItemProvider, to share: inout StoredShare, in folder: URL) async
    {
        let types = provider.registeredTypeIdentifiers.compactMap { UTType($0) }
        // A page in Safari is a link, and a file in Files is a link to a file.
        if !provider.hasItemConformingToTypeIdentifier(UTType.fileURL.identifier) {
            if types.contains(where: { $0.conforms(to: .url) }) {
                if let url = await read(NSURL.self, from: provider, as: { $0.absoluteString }) {
                    if share.url == nil { share.url = url }
                    return
                }
            } else if types.contains(where: { $0.conforms(to: .text) }),
                provider.suggestedName == nil
            {
                if let text = await read(NSString.self, from: provider, as: { $0 as String }) {
                    share.text = [share.text, text].compactMap { $0 }.joined(separator: "\n")
                    return
                }
            }
        }
        guard let type = types.first(where: { !$0.conforms(to: .url) }),
            let file = await copy(type, from: provider, to: folder, index: share.files.count)
        else {
            share.unreadableFiles += 1
            return
        }
        share.files.append(file)
    }

    private func read<T: NSItemProviderReading & SendableMetatype>(
        _ kind: T.Type, from provider: NSItemProvider, as text: @escaping @Sendable (T) -> String?
    ) async -> String? {
        await withCheckedContinuation { continuation in
            _ = provider.loadObject(ofClass: kind) { object, _ in
                continuation.resume(returning: (object as? T).flatMap(text))
            }
        }
    }

    /// Copies one file into a folder of its own, since two can have one name.
    private func copy(
        _ type: UTType, from provider: NSItemProvider, to folder: URL, index: Int
    ) async -> StoredShare.File? {
        await withCheckedContinuation { continuation in
            _ = provider.loadFileRepresentation(forTypeIdentifier: type.identifier) { source, _ in
                // The system deletes `source` when this returns.
                guard let source else { return continuation.resume(returning: nil) }
                let name = source.lastPathComponent
                let own = folder.appendingPathComponent(String(index), isDirectory: true)
                do {
                    try FileManager.default.createDirectory(
                        at: own, withIntermediateDirectories: true)
                    try FileManager.default.copyItem(
                        at: source, to: own.appendingPathComponent(name))
                    continuation.resume(
                        returning: StoredShare.File(
                            path: "\(index)/\(name)", name: name, mimeType: type.preferredMIMEType))
                } catch {
                    continuation.resume(returning: nil)
                }
            }
        }
    }

    /// The share sheet has no call that opens its app, but the application is above this controller.
    private func openApp() {
        guard
            let scheme = Bundle.main.object(forInfoDictionaryKey: "CrosstiveAppScheme") as? String,
            let url = URL(string: "\(scheme)://share")
        else { return }
        var responder: UIResponder? = self
        while let current = responder {
            if let application = current as? UIApplication {
                application.open(url)
                return
            }
            responder = current.next
        }
    }
}
