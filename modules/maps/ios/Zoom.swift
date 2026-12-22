import MapKit

/// Between a zoom, where a world of `256 * 2^zoom` points shows all longitudes,
/// and MapKit's distance from the camera to the middle of the map.
enum Zoom {
    /// Meters a point of the screen shows at the equator at zoom 0.
    private static let metersPerPoint = 2 * Double.pi * 6_378_137 / 256
    /// MapKit's camera sees 30 degrees from the top of the map to the bottom.
    private static let halfHeight = tan(Double.pi / 12)

    static func distance(_ zoom: Double, latitude: Double, height: Double) -> Double {
        metersPerPoint * cos(latitude * .pi / 180) / pow(2, zoom) * height / 2 / halfHeight
    }

    static func zoom(distance: Double, latitude: Double, height: Double) -> Double {
        log2(metersPerPoint * cos(latitude * .pi / 180) * height / 2 / halfHeight / distance)
    }
}
