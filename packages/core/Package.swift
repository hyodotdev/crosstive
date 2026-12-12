// swift-tools-version: 6.0
// What an app built with SwiftPM links: the Swift runtime and the C++ runtime
// headers. `ios/Package.swift` builds the same Swift sources for `swift test`.
import PackageDescription

let package = Package(
    name: "CrosstiveRuntime",
    platforms: [.iOS("15.1"), .tvOS("15.1")],
    products: [
        .library(name: "CrosstiveRuntime", targets: ["CrosstiveRuntime"]),
        .library(name: "CrosstiveCxx", targets: ["CrosstiveCxx"]),
    ],
    targets: [
        .target(name: "CrosstiveRuntime", path: "ios/Sources/CrosstiveRuntime"),
        .target(name: "CrosstiveCxx", path: "cpp", publicHeadersPath: "."),
    ],
    swiftLanguageModes: [.v5],
    cxxLanguageStandard: .cxx20
)
