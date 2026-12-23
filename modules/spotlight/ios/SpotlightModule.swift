import CoreSpotlight
import CrosstiveRuntime
import UniformTypeIdentifiers

/// The Swift implementation of the Spotlight module.
final class SpotlightModule: SpotlightSpec {
    /// Both keep what started the app until JavaScript listens.
    private let openedItems = Broadcast<OpenedItem>(waits: true)
    private let searches = Broadcast<SearchedText>(waits: true)
    private let latest = LatestCall()

    init() {
        DispatchQueue.main.async { [openedItems, searches] in
            _ = AppEvents.shared.onUserActivity { activity in
                switch activity.activityType {
                case CSSearchableItemActionType:
                    guard let id = activity.userInfo?[CSSearchableItemActivityIdentifier] as? String
                    else { return }
                    openedItems.send(OpenedItem(id: id))
                case CSQueryContinuationActionType:
                    guard let text = activity.userInfo?[CSSearchQueryString] as? String
                    else { return }
                    searches.send(SearchedText(text: text))
                default: break
                }
            }
        }
    }

    func isAvailable() -> Bool { CSSearchableIndex.isIndexingAvailable() }

    func set(items: [SearchItem]) async throws(SpotlightError) {
        let call = CallOrder.current
        var searchable: [CSSearchableItem] = []
        for item in items { searchable.append(try await Self.searchable(item)) }
        let ready = searchable
        try await change { index in
            try await Self.finished { done in
                latest.set(ready, call) {
                    // A later call took them all.
                    if $0.isEmpty { return done(nil) }
                    index.indexSearchableItems($0, completionHandler: done)
                }
            }
        }
    }

    func remove(ids: [String]) async throws(SpotlightError) {
        let call = CallOrder.current
        try await change { index in
            try await Self.finished { done in
                latest.remove(ids, call) {
                    if $0.isEmpty { return done(nil) }
                    index.deleteSearchableItems(withIdentifiers: $0, completionHandler: done)
                }
            }
        }
    }

    func removeGroup(group: String) async throws(SpotlightError) {
        let call = CallOrder.current
        try await change { index in
            try await Self.handOver { done in
                latest.removeGroup(group, call) {
                    index.deleteSearchableItems(
                        withDomainIdentifiers: [group], completionHandler: done)
                }
            }
        }
    }

    func removeAll() async throws(SpotlightError) {
        try await change { index in
            try await Self.handOver { done in
                latest.removeAll { index.deleteAllSearchableItems(completionHandler: done) }
            }
        }
    }

    func opened() -> AsyncStream<OpenedItem> { openedItems.stream() }

    func searched() -> AsyncStream<SearchedText> { searches.stream() }

    private func change(
        _ work: (CSSearchableIndex) async throws -> Void
    ) async throws(SpotlightError) {
        guard isAvailable() else { throw .unavailable }
        do {
            try await work(.default())
        } catch let error as CSIndexError where error.code == .quotaExceeded {
            throw .full
        } catch let error as CSIndexError where error.code == .indexingUnsupported {
            throw .unavailable
        } catch {
            throw .failed(message: error.localizedDescription)
        }
    }

    /// Waits for the answer of iOS.
    private static func finished(
        _ work: (@escaping @Sendable (Error?) -> Void) -> Void
    ) async throws {
        try await withCheckedThrowingContinuation { (done: CheckedContinuation<Void, any Error>) in
            work { error in
                if let error { done.resume(throwing: error) } else { done.resume() }
            }
        }
    }

    /// iOS answers once it has rewritten its index, minutes later or never.
    /// It has the request by then, so only an early refusal is waited for.
    private static func handOver(
        _ work: (@escaping @Sendable (Error?) -> Void) -> Void
    ) async throws {
        let (answers, answer) = AsyncStream<Error?>.makeStream()
        work { answer.yield($0) }
        let late = Task {
            try? await Task.sleep(nanoseconds: 1_000_000_000)
            answer.yield(nil)
        }
        defer { late.cancel() }
        for await error in answers {
            if let error { throw error }
            return
        }
    }

    private static func searchable(_ item: SearchItem) async throws(SpotlightError)
        -> CSSearchableItem
    {
        guard !item.id.isEmpty, !item.title.isEmpty else {
            throw .invalidInput(message: "An item has no `id` or no `title`.")
        }
        let attributes = CSSearchableItemAttributeSet(contentType: .content)
        attributes.title = item.title
        attributes.contentDescription = item.text
        attributes.keywords = item.keywords
        if let uri = item.pictureUri { attributes.thumbnailData = try await picture(uri, item.id) }
        let searchable = CSSearchableItem(
            uniqueIdentifier: item.id, domainIdentifier: item.group, attributeSet: attributes)
        // Without a date, iOS removes it after a month.
        searchable.expirationDate =
            item.expiresAtMs.map { Date(timeIntervalSince1970: $0 / 1000) } ?? .distantFuture
        return searchable
    }

    private static func picture(_ uri: String, _ id: String) async throws(SpotlightError) -> Data {
        do {
            guard let url = URL(string: uri) else { throw URLError(.badURL) }
            let (data, response) = try await URLSession.shared.data(from: url)
            if let status = (response as? HTTPURLResponse)?.statusCode, status != 200 {
                throw URLError(.badServerResponse)
            }
            return data
        } catch {
            throw .invalidInput(
                message: "The picture of \(id) cannot be read. \(error.localizedDescription)")
        }
    }
}
