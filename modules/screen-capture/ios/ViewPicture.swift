import UIKit

/// Draws views of the app into pictures.
enum ViewPicture {
    /// The view React Native gave the name `nativeID`, or the app's window without one.
    @MainActor
    static func draw(_ name: String?) throws(ScreenCaptureError) -> UIImage {
        let windows = appWindows()
        guard let main = windows.first(where: \.isKeyWindow) ?? windows.last else { throw .busy }
        guard let view = name == nil ? main : find(name ?? "", in: windows) else { throw .notFound }
        let size = view.bounds.size
        guard size.width >= 1, size.height >= 1 else {
            throw .failed(message: "The view has no size.")
        }
        let format = UIGraphicsImageRendererFormat()
        format.opaque = false
        format.scale = view.traitCollection.displayScale
        return UIGraphicsImageRenderer(size: size, format: format).image { renderer in
            // The system's snapshot has effects such as blur, but not what lies off the screen.
            let fits =
                view.window.map { window in
                    // Half a point off is a rounding of the layout.
                    window.bounds.insetBy(dx: -0.5, dy: -0.5)
                        .contains(view.convert(view.bounds, to: window))
                } ?? true
            if !fits || !view.drawHierarchy(in: view.bounds, afterScreenUpdates: true) {
                view.layer.render(in: renderer.cgContext)
            }
        }
    }

    /// The picture over white where it is transparent, which a JPEG cannot be.
    static func onWhite(_ picture: UIImage) -> UIImage {
        let format = UIGraphicsImageRendererFormat()
        format.opaque = true
        format.scale = picture.scale
        let area = CGRect(origin: .zero, size: picture.size)
        return UIGraphicsImageRenderer(size: picture.size, format: format).image { renderer in
            UIColor.white.setFill()
            renderer.fill(area)
            picture.draw(in: area)
        }
    }

    /// The windows of the scene the user sees, back to front. None in the background.
    @MainActor
    private static func appWindows() -> [UIWindow] {
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        let scene =
            scenes.first { $0.activationState == .foregroundActive }
            ?? scenes.first { $0.activationState == .foregroundInactive }
        return scene?.windows.filter { !$0.isHidden } ?? []
    }

    /// The view on top wins when two have the name.
    @MainActor
    private static func find(_ name: String, in windows: [UIWindow]) -> UIView? {
        let property = NSSelectorFromString("nativeId")
        func search(_ view: UIView) -> UIView? {
            // `nativeId` is a public property of React Native's own view class.
            if view.responds(to: property), view.value(forKey: "nativeId") as? String == name {
                return view
            }
            for child in view.subviews.reversed() {
                if let found = search(child) { return found }
            }
            return nil
        }
        for window in windows.reversed() {
            if let found = search(window) { return found }
        }
        return nil
    }
}
