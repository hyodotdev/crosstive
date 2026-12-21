import Foundation

/// Where every view of one type sends an event. Each subscriber gets every
/// event sent after it subscribed.
public final class ViewEvents<Payload: Wire & Sendable>: @unchecked Sendable {
    private let lock = NSLock()
    private var subscribers: [UUID: AsyncStream<Payload>.Continuation] = [:]

    public init() {}

    public func send(_ payload: Payload) {
        let all = lock.withLock { Array(subscribers.values) }
        for subscriber in all {
            subscriber.yield(payload)
        }
    }

    /// A stream that is subscribed by the time this returns.
    public func stream() -> AsyncStream<Payload> {
        AsyncStream { continuation in
            let key = UUID()
            lock.withLock { subscribers[key] = continuation }
            continuation.onTermination = { [weak self] _ in
                guard let self else { return }
                self.lock.withLock { self.subscribers[key] = nil }
            }
        }
    }
}

#if canImport(AppKit) && !canImport(UIKit)
    import AppKit

    /// `swift test` builds for the Mac, where a view is AppKit's.
    public typealias UIView = NSView
#elseif canImport(UIKit)
    import UIKit
#endif

#if canImport(UIKit) || canImport(AppKit)

    /// A number any thread reads and adds to.
    private final class Counter: @unchecked Sendable {
        private let lock = NSLock()
        private var count = 0

        var value: Int { lock.withLock { count } }

        func increment() {
            lock.withLock { count += 1 }
        }
    }

    /// What a container asks of the host of its views, whatever their type.
    public protocol ViewAttaching: Sendable {
        /// `container` is on screen for the view `id`. Main thread only.
        func attach(_ id: Int32, _ container: UIView)
        /// `container` no longer shows the view `id`. Main thread only.
        func detach(_ id: Int32, _ container: UIView)
    }

    /// The views of one type that are on screen, by the id their React component
    /// chose. A view exists while it has both a container and props, whichever
    /// came first. Generated bridges own one host per view.
    public final class ViewHost<View: UIView, Props: Sendable>: ViewAttaching, @unchecked Sendable {
        private struct Entry {
            weak var container: UIView?
            /// Names the container even while it is going away, when `container` reads nil.
            var containerId: ObjectIdentifier?
            /// What `runtimes` was when the container came: it is on a screen of that JavaScript.
            var runtime = 0
            var props: Props?
            var view: View?
            /// Commands that arrived before the view existed.
            var pending: [@MainActor (View) -> Void] = []
        }

        private let make: @MainActor (Int32) -> View
        private let show: @MainActor (View, Props) -> Void
        // Read and written on the main thread only.
        private var entries: [Int32: Entry] = [:]
        /// How many JavaScript runtimes went away.
        private let runtimes = Counter()

        public init(
            make: @escaping @MainActor (Int32) -> View,
            update: @escaping @MainActor (View, Props) -> Void
        ) {
            self.make = make
            show = update
        }

        public func attach(_ id: Int32, _ container: UIView) {
            MainActor.assumeIsolated {
                var entry = entries[id] ?? Entry()
                // A reload can leave the view in the container of the screen before it.
                if let view = entry.view, view.superview !== container {
                    view.removeFromSuperview()
                    entry.view = nil
                }
                entry.container = container
                entry.containerId = ObjectIdentifier(container)
                entry.runtime = runtimes.value
                entries[id] = entry
                appear(id)
            }
        }

        public func detach(_ id: Int32, _ container: UIView) {
            MainActor.assumeIsolated {
                guard var entry = entries[id], entry.containerId == ObjectIdentifier(container)
                else { return }
                entry.view?.removeFromSuperview()
                entry.view = nil
                entry.container = nil
                entry.containerId = nil
                entries[id] = entry.props == nil ? nil : entry
            }
        }

        /// Shows `props` in the view `id`, which appears now if its container is here.
        public func update(_ id: Int32, _ props: Props) {
            onMain {
                self.entries[id, default: Entry()].props = props
                if let view = self.entries[id]?.view {
                    self.show(view, props)
                } else {
                    self.appear(id)
                }
            }
        }

        /// The component of the view `id` is gone.
        public func drop(_ id: Int32) {
            onMain { self.forget(id) }
        }

        /// Runs `run` on the view `id`, once it exists.
        public func command(_ id: Int32, _ run: @escaping @MainActor @Sendable (View) -> Void) {
            onMain {
                if let view = self.entries[id]?.view {
                    run(view)
                } else {
                    self.entries[id]?.pending.append(run)
                }
            }
        }

        /// The JavaScript that chose the ids is gone, so every component is. A
        /// container that is still here is on a screen of that JavaScript, and
        /// shows no view of the next one, which reuses the ids.
        public func reset() {
            // Counted on this thread: a container the next JavaScript mounts comes after.
            runtimes.increment()
            onMain {
                for id in Array(self.entries.keys) {
                    self.forget(id)
                }
            }
        }

        /// Removes the view `id` and its props. Its container stays until it detaches.
        @MainActor
        private func forget(_ id: Int32) {
            guard var entry = entries[id] else { return }
            entry.view?.removeFromSuperview()
            entry.view = nil
            entry.props = nil
            entry.pending = []
            entries[id] = entry.containerId == nil ? nil : entry
        }

        /// Creates the view `id` once it has a container of this JavaScript and props.
        @MainActor
        private func appear(_ id: Int32) {
            guard let entry = entries[id], entry.view == nil, entry.runtime == runtimes.value,
                let container = entry.container, let props = entry.props
            else { return }
            let view = make(id)
            view.frame = container.bounds
            #if canImport(UIKit)
                view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
            #else
                view.autoresizingMask = [.width, .height]
            #endif
            container.addSubview(view)
            entries[id]?.view = view
            entries[id]?.pending = []
            show(view, props)
            for run in entry.pending {
                run(view)
            }
        }

        private func onMain(_ work: @escaping @MainActor @Sendable () -> Void) {
            if Thread.isMainThread {
                MainActor.assumeIsolated(work)
            } else {
                DispatchQueue.main.async { MainActor.assumeIsolated(work) }
            }
        }
    }
#endif
