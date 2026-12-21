import XCTest

@testable import CrosstiveRuntime

#if canImport(AppKit) && !canImport(UIKit)
    import AppKit
#else
    import UIKit
#endif

private final class Label: UIView {
    var text = ""
}

@MainActor
final class ViewHostTests: XCTestCase {
    private var made = 0
    private lazy var host = ViewHost<Label, String>(
        make: { [unowned self] _ in
            made += 1
            return Label()
        }, update: { $0.text = $1 })

    private func shown(in container: UIView) -> [String] {
        container.subviews.compactMap { ($0 as? Label)?.text }
    }

    func testAViewAppearsOnceItHasAContainerAndProps() {
        let container = UIView()
        host.update(1, "first")
        XCTAssertEqual(shown(in: container), [])
        host.attach(1, container)
        XCTAssertEqual(shown(in: container), ["first"])
        host.update(1, "second")
        XCTAssertEqual(shown(in: container), ["second"])
        host.drop(1)
        XCTAssertEqual(shown(in: container), [])
    }

    func testAResetForgetsPropsAndCommands() {
        let container = UIView()
        var ran = 0
        host.update(1, "before")
        host.command(1) { _ in ran += 1 }
        host.reset()
        host.attach(1, container)
        XCTAssertEqual(shown(in: container), [])
        host.update(1, "after")
        XCTAssertEqual(shown(in: container), ["after"])
        XCTAssertEqual(ran, 0)
    }

    func testAContainerFromBeforeAResetShowsNoViewOfTheNextJavaScript() {
        let stale = UIView()
        let next = UIView()
        host.attach(1, stale)
        host.update(1, "before")
        host.reset()
        XCTAssertEqual(shown(in: stale), [])
        host.update(1, "after")
        XCTAssertEqual(shown(in: stale), [])
        XCTAssertEqual(made, 1)
        host.attach(1, next)
        XCTAssertEqual(shown(in: next), ["after"])
        XCTAssertEqual(made, 2)
        // The stale container leaves late and takes nothing with it.
        host.detach(1, stale)
        XCTAssertEqual(shown(in: next), ["after"])
        host.detach(1, next)
        XCTAssertEqual(shown(in: next), [])
    }

    func testAContainerCountsAsStaleFromTheMomentOfTheResetOnAnyThread() {
        let host = host
        host.attach(1, UIView())
        let done = DispatchSemaphore(value: 0)
        Thread.detachNewThread {
            host.reset()
            done.signal()
        }
        // The main thread waits here, so it has not forgotten the views yet.
        done.wait()
        host.update(1, "after")
        XCTAssertEqual(made, 0)
    }
}
