import CrosstiveRuntime
import PassKit

/// The Swift implementation of the WalletPasses module.
final class WalletPassesModule: WalletPassesSpec, Sendable {
    /// The screen that shows passes.
    @MainActor private var screen: PassScreen?

    init() {}

    func canAdd() async -> Bool { await MainActor.run { PKAddPassesViewController.canAddPasses() } }

    func addIOS(passUris: [String]) async throws(WalletPassesError) -> Bool {
        guard await canAdd() else { throw .unavailable }
        guard !passUris.isEmpty else { throw .invalidPass(message: "There is no pass to add.") }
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
                throw .invalidPass(message: error.localizedDescription)
            }
        }
        guard screen == nil, let presenter = AppScreen.top else { throw .busy }
        guard let controller = PKAddPassesViewController(passes: passes) else {
            throw .failed(message: "Apple Wallet does not show these passes.")
        }
        let screen = PassScreen()
        self.screen = screen
        defer { self.screen = nil }
        await screen.show(controller, from: presenter)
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

    @MainActor
    private static func find(_ type: String, _ serialNumber: String) -> PKPass? {
        guard PKPassLibrary.isPassLibraryAvailable() else { return nil }
        return PKPassLibrary().pass(withPassTypeIdentifier: type, serialNumber: serialNumber)
    }

    private static func read(_ uri: String) async throws(WalletPassesError) -> Data {
        guard let url = URL(string: uri) else {
            throw .invalidPass(message: "`\(uri)` is no address.")
        }
        do {
            let (data, response) = try await URLSession.shared.data(from: url)
            if let status = (response as? HTTPURLResponse)?.statusCode, status != 200 {
                throw WalletPassesError.invalidPass(message: "The server answered with \(status).")
            }
            return data
        } catch let error as WalletPassesError {
            throw error
        } catch {
            throw .invalidPass(message: error.localizedDescription)
        }
    }
}

/// Apple's screen with passes, until it closes.
@MainActor
private final class PassScreen: NSObject, PKAddPassesViewControllerDelegate,
    UIAdaptivePresentationControllerDelegate
{
    private var closed: CheckedContinuation<Void, Never>?

    func show(_ controller: PKAddPassesViewController, from presenter: UIViewController) async {
        controller.delegate = self
        await withCheckedContinuation { continuation in
            closed = continuation
            presenter.present(controller, animated: true)
            controller.presentationController?.delegate = self
        }
    }

    nonisolated func addPassesViewControllerDidFinish(_ controller: PKAddPassesViewController) {
        MainActor.assumeIsolated {
            controller.dismiss(animated: true) { self.finish() }
        }
    }

    /// The user pulled it down.
    func presentationControllerDidDismiss(_: UIPresentationController) { finish() }

    private func finish() {
        closed?.resume()
        closed = nil
    }
}
