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
    private let host = ViewHost<Label, String>(make: { _ in Label() }, update: { $0.text = $1 })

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

    func testAContainerMountedBeforeAResetShowsTheNextProps() {
        let container = UIView()
        host.attach(1, container)
        host.reset()
        host.update(1, "after")
        XCTAssertEqual(shown(in: container), ["after"])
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

    func testAViewMovesToTheContainerThatReplacesAStaleOne() {
        let stale = UIView()
        let next = UIView()
        host.attach(1, stale)
        host.reset()
        host.update(1, "after")
        XCTAssertEqual(shown(in: stale), ["after"])
        host.attach(1, next)
        XCTAssertEqual(shown(in: stale), [])
        XCTAssertEqual(shown(in: next), ["after"])
        // The stale container leaves late and takes nothing with it.
        host.detach(1, stale)
        XCTAssertEqual(shown(in: next), ["after"])
        host.detach(1, next)
        XCTAssertEqual(shown(in: next), [])
    }
}
