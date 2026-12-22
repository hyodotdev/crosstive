import XCTest

@testable import CrosstiveRuntime

private final class Log: @unchecked Sendable {
    private let lock = NSLock()
    private var kept: [Int] = []

    var values: [Int] { lock.withLock { kept } }

    func add(_ value: Int) { lock.withLock { kept.append(value) } }
}

final class BroadcastTests: XCTestCase {
    private func listen(_ events: Broadcast<Int>, _ log: Log) -> Task<Void, Never> {
        let stream = events.stream()
        return Task { for await value in stream { log.add(value) } }
    }

    func testDeliveredWaitsForEveryValueSentBefore() async {
        for _ in 0..<200 {
            let events = Broadcast<Int>()
            let logs = [Log(), Log()]
            let tasks = logs.map { listen(events, $0) }
            for value in 0..<20 { events.send(value) }
            await events.delivered()
            for log in logs { XCTAssertEqual(log.values, Array(0..<20)) }
            for task in tasks { task.cancel() }
        }
    }

    func testDeliveredReturnsWithoutAListener() async {
        await Broadcast<Int>().delivered()
    }

    func testDeliveredReturnsWhenTheListenerLeaves() async {
        for _ in 0..<200 {
            let events = Broadcast<Int>()
            let task = listen(events, Log())
            for value in 0..<20 { events.send(value) }
            async let delivered: Void = events.delivered()
            task.cancel()
            await delivered
            await task.value
        }
    }
}
