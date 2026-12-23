import Foundation
import XCTest

@testable import CrosstiveRuntime

/// Keeps the order its member was entered in.
private final class Recorder: @unchecked Sendable {
    private let lock = NSLock()
    private var entered: [Int] = []

    var values: [Int] {
        lock.withLock { entered }
    }

    func record(_ value: Int) async {
        lock.withLock { entered.append(value) }
        try? await Task.sleep(nanoseconds: 1_000)
    }
}

final class CallOrderTests: XCTestCase {
    private func entered(_ ordering: CallOrder.Ordering) async -> [Int] {
        let calls = CallOrder()
        let recorder = Recorder()
        await withCheckedContinuation { finished in
            let group = DispatchGroup()
            for value in 0..<500 {
                group.enter()
                calls.start(
                    {
                        await recorder.record(value)
                        group.leave()
                    }, ordering)
            }
            group.notify(queue: .global()) { finished.resume() }
        }
        return recorder.values
    }

    func testMembersStartInCallOrder() async throws {
        guard #available(macOS 26.0, iOS 26.0, tvOS 26.0, *) else {
            throw XCTSkip("needs `Task.immediate`")
        }
        for _ in 0..<10 {
            let values = await entered(.immediate)
            XCTAssertEqual(values, Array(0..<500))
        }
    }

    /// `start(); stop(); start()` in one turn of JavaScript ends only the first.
    func testAStopEndsOnlyTheCallsBeforeIt() async {
        let (calls, stops, recorder) = (CallOrder(), Stops(), Recorder())
        let start = { (value: Int, group: DispatchGroup) in
            group.enter()
            calls.start {
                let call = CallOrder.current
                try? await Task.sleep(nanoseconds: 1_000)
                if !stops.came(after: call) { await recorder.record(value) }
                group.leave()
            }
        }
        await withCheckedContinuation { finished in
            let group = DispatchGroup()
            start(1, group)
            stops.add()
            start(2, group)
            group.notify(queue: .global()) { finished.resume() }
        }
        XCTAssertEqual(recorder.values, [2])
    }

    func testMembersRunInCallOrderOnATaskExecutor() async throws {
        guard #available(macOS 15.0, iOS 18.0, tvOS 18.0, *) else {
            throw XCTSkip("needs task executors")
        }
        for _ in 0..<10 {
            let values = await entered(.executor)
            XCTAssertEqual(values, Array(0..<500))
        }
    }
}
