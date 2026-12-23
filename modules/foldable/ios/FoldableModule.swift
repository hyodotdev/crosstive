import CrosstiveRuntime
import UIKit

/// The Swift implementation of the Foldable module: the hinge as UIKit tells it from iOS 27.1 on.
final class FoldableModule: FoldableSpec {
    private let changes = Broadcast<FoldChange>()
    // `canImport` tells the SDK of iOS 27.1, which has the hinge.
    #if canImport(UIKit, _version: 9127.0.85)
        private let observer: FoldObserver?
    #endif

    init() {
        #if canImport(UIKit, _version: 9127.0.85)
            if #available(iOS 27.1, *) {
                observer = FoldObserver(changes: changes)
            } else {
                observer = nil
            }
        #endif
    }

    func state() async -> FoldState? {
        #if canImport(UIKit, _version: 9127.0.85)
            return await observer?.state()
        #else
            return nil
        #endif
    }

    func changed() -> AsyncStream<FoldChange> {
        #if canImport(UIKit, _version: 9127.0.85)
            if let observer { Task { await observer.start() } }
        #endif
        return changes.stream()
    }

    func javaScriptStopped() {
        #if canImport(UIKit, _version: 9127.0.85)
            if let observer { Task { await observer.stop() } }
        #endif
    }
}
