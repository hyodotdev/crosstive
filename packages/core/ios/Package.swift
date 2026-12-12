// swift-tools-version:5.9
// Builds the runtime on the host so `swift test` can run its unit tests. Apps
// consume the runtime through CrosstiveRuntime.podspec, not this file.
import PackageDescription

let package = Package(
    name: "CrosstiveRuntime",
    platforms: [.iOS("15.1"), .macOS(.v12)],
    targets: [
        .target(name: "CrosstiveRuntime", path: "Sources/CrosstiveRuntime"),
        .testTarget(
            name: "CrosstiveRuntimeTests",
            dependencies: ["CrosstiveRuntime"],
            path: "Tests/CrosstiveRuntimeTests"
        ),
    ]
)
