import CrosstiveRuntime
import Foundation
import WidgetKit

/// The Swift implementation of the Widgets module. The extension in
/// `ios-extension/` draws what this saves.
final class WidgetsModule: WidgetsSpec {
    /// The names under `widgets` in `crosstive.json`, which the build writes.
    private let names = Set(
        Bundle.main.object(forInfoDictionaryKey: "CrosstiveWidgets") as? [String] ?? [])
    private let order = CallOrder()

    func show(widget: String, faces: [WidgetFace]) async throws(WidgetsError) {
        let file = try file(of: widget)
        try faces.check()
        let call = order.next()
        var stored = StoredWidget(faces: [])
        for face in faces { stored.faces.append(try await face.stored()) }
        let content = stored
        do {
            // The pictures of an earlier call may arrive after those of a later one.
            try order.ifNewest(call, of: widget) {
                try JSONEncoder().encode(content).write(
                    to: file,
                    options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
            }
        } catch {
            throw .failed(message: error.localizedDescription)
        }
        WidgetCenter.shared.reloadTimelines(ofKind: widget)
        WidgetPictures.deleteUnused(widgets: names)
    }

    func clear(widget: String) async throws(WidgetsError) {
        let file = try file(of: widget)
        order.ifNewest(order.next(), of: widget) { try? FileManager.default.removeItem(at: file) }
        WidgetCenter.shared.reloadTimelines(ofKind: widget)
        WidgetPictures.deleteUnused(widgets: names)
    }

    func placed() async throws(WidgetsError) -> [PlacedWidget] {
        guard #available(iOS 16, *) else { throw .unsupported }
        let result = await withCheckedContinuation { answer in
            WidgetCenter.shared.getCurrentConfigurations { result in
                answer.resume(
                    returning: result.map { widgets in
                        widgets.compactMap { widget in
                            WidgetSize(widget.family).map {
                                PlacedWidget(widget: widget.kind, size: $0)
                            }
                        }
                    })
            }
        }
        switch result {
        case .success(let widgets): return widgets.filter { names.contains($0.widget) }
        case .failure(let error): throw .failed(message: error.localizedDescription)
        }
    }

    private func file(of widget: String) throws(WidgetsError) -> URL {
        guard #available(iOS 16, *) else { throw .unsupported }
        guard names.contains(widget) else { throw .unknownWidget }
        guard let file = StoredWidget.file(of: widget), let pictures = StoredWidget.pictures()
        else { throw .failed(message: "The app is not signed for its app group.") }
        try? FileManager.default.createDirectory(at: pictures, withIntermediateDirectories: true)
        return file
    }
}

/// Lets the last call for a widget win, whichever ends first.
private final class CallOrder: @unchecked Sendable {
    private let lock = NSLock()
    private var last = 0
    private var done: [String: Int] = [:]

    func next() -> Int {
        lock.withLock {
            last += 1
            return last
        }
    }

    func ifNewest(_ call: Int, of widget: String, _ work: () throws -> Void) rethrows {
        try lock.withLock {
            guard call > done[widget] ?? 0 else { return }
            try work()
            done[widget] = call
        }
    }
}

extension WidgetSize {
    @available(iOS 16, *)
    fileprivate init?(_ family: WidgetFamily) {
        switch family {
        case .systemSmall: self = .small
        case .systemMedium: self = .medium
        case .systemLarge: self = .large
        case .systemExtraLarge: self = .extraLarge
        case .accessoryCircular: self = .lockCircle
        case .accessoryRectangular: self = .lockRectangle
        case .accessoryInline: self = .lockLine
        default: return nil
        }
    }
}
