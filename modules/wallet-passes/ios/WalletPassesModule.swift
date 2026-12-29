import CrosstiveRuntime
import PassKit

/// The Swift implementation of the WalletPasses module.
final class WalletPassesModule: WalletPassesSpec, Sendable {
    init() {}

    func canAdd() async -> Bool { await MainActor.run { PKAddPassesViewController.canAddPasses() } }

    func addIOS(passUris: [String]) async throws(WalletPassesError) -> Bool {
        guard await canAdd() else { throw .unavailable }
        guard !passUris.isEmpty else { throw .invalidInput(message: "There is no pass to add.") }
        var files: [Data] = []
        for uri in passUris { files.append(try await Self.read(uri)) }
        return try await show(files)
    }

    @MainActor
    private func show(_ files: [Data]) async throws(WalletPassesError) -> Bool {
        var passes: [PKPass] = []
        for file in files {
            do {
                passes.append(try PKPass(data: file))
            } catch {
                throw .invalidInput(message: error.localizedDescription)
            }
        }
        try await PassScreen.show(passes)
        // The screen does not tell what the user chose.
        let library = PKPassLibrary()
        return passes.allSatisfy(library.containsPass)
    }

    @MainActor
    func hasIOS(passType: String, serialNumber: String) async -> Bool {
        Self.find(passType, serialNumber) != nil
    }

    @MainActor
    func openIOS(passType: String, serialNumber: String) async -> Bool {
        guard let url = Self.find(passType, serialNumber)?.passURL else { return false }
        return await UIApplication.shared.open(url)
    }

    func javaScriptStopped() { PassScreen.reloads.add() }

    @MainActor
    private static func find(_ type: String, _ serialNumber: String) -> PKPass? {
        guard PKPassLibrary.isPassLibraryAvailable() else { return nil }
        return PKPassLibrary().pass(withPassTypeIdentifier: type, serialNumber: serialNumber)
    }

    private static func read(_ uri: String) async throws(WalletPassesError) -> Data {
        guard let url = URL(string: uri) else {
            throw .invalidInput(message: "`\(uri)` is no address.")
        }
        if url.isFileURL {
            do {
                return try Data(contentsOf: url)
            } catch {
                throw .unreadable(message: error.localizedDescription)
            }
        }
        guard ["https", "http"].contains(url.scheme?.lowercased()) else {
            throw .invalidInput(message: "`\(uri)` is no address of a file or a server.")
        }
        do {
            let (data, response) = try await URLSession.shared.data(from: url)
            if let status = (response as? HTTPURLResponse)?.statusCode, status != 200 {
                throw WalletPassesError.network(message: "The server answered with \(status).")
            }
            return data
        } catch let error as WalletPassesError {
            throw error
        } catch {
            throw .network(message: error.localizedDescription)
        }
    }
}

/// Apple's screen with passes, until it closes. It goes without a word when the app dismisses a
/// screen under it, so the screen owns this object, which then replies as it is let go.
@MainActor
private final class PassScreen: NSObject, PKAddPassesViewControllerDelegate,
    UIAdaptivePresentationControllerDelegate
{
    /// The one that is open.
    private static weak var open: PassScreen?
    nonisolated static let reloads = Stops()
    /// The key under which Apple's screen owns its delegate.
    private static var owned: UInt8 = 0

    private enum End { case refused, closed, busy }

    /// Set when Apple's screen is there.
    private var isShown = false
    private var reply: (@Sendable (End) -> Void)?

    private init(_ reply: @escaping @Sendable (End) -> Void) { self.reply = reply }

    static func show(_ passes: [PKPass]) async throws(WalletPassesError) {
        let call = CallOrder.current
        guard let presenter = await AppScreen.ready(), open == nil, !reloads.came(after: call)
        else {
            throw .busy
        }
        let end = await withCheckedContinuation { continuation in
            // Made here, so only UIKit keeps it.
            guard let controller = PKAddPassesViewController(passes: passes) else {
                return continuation.resume(returning: End.refused)
            }
            let screen = PassScreen { continuation.resume(returning: $0) }
            controller.delegate = screen
            controller.presentationController?.delegate = screen
            objc_setAssociatedObject(controller, &owned, screen, .OBJC_ASSOCIATION_RETAIN)
            open = screen
            presenter.present(controller, animated: true) { [weak screen] in
                screen?.isShown = true
            }
        }
        open = nil
        switch end {
        case .closed: return
        // UIKit did not present it, as when another screen just opened.
        case .busy: throw .busy
        case .refused: throw .failed(message: "Apple Wallet does not show these passes.")
        }
    }

    nonisolated func addPassesViewControllerDidFinish(_ controller: PKAddPassesViewController) {
        MainActor.assumeIsolated {
            controller.dismiss(animated: true) { [self] in finish() }
        }
    }

    /// The user pulled it down.
    func presentationControllerDidDismiss(_: UIPresentationController) { finish() }

    private func finish() {
        reply?(.closed)
        reply = nil
    }

    deinit { reply?(isShown ? .closed : .busy) }
}
