import UIKit

/// The Swift implementation of the Symbols module, on iOS and tvOS.
final class SymbolsModule: SymbolsSpec {
    init() {}

    func exists(name: String) -> Bool { UIImage(systemName: name) != nil }
}
