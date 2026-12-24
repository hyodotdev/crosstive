import Foundation

/// The JavaScript a release build runs. The app template asks for it at every
/// start; a module such as Updates may choose another than the app's own.
@MainActor
public enum JavaScriptBundle {
    /// Chooses the file, or `nil` for the app's own. Called at every start of
    /// JavaScript, so set it in a module that starts with the app.
    public static var chooser: (() -> URL?)?

    /// Starts JavaScript again. The app template sets it.
    public static var reloader: (() -> Void)?

    /// The file to start with.
    public static var url: URL? {
        chooser?() ?? Bundle.main.url(forResource: "main", withExtension: "jsbundle")
    }

    /// Starts JavaScript again, with the bundle that `chooser` gives then.
    public static func reload() { reloader?() }
}
