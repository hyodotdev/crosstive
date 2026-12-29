import CrosstiveRuntime
import SwiftUI
import UIKit

/// Draws a gradient between the colors of a grid: SwiftUI's from iOS 18, and a picture before.
final class MeshGradientView: UIView, MeshGradientViewSpec {
    var events = MeshGradientViewEvents()

    private var mesh: Mesh?
    /// A `MeshModel`, from iOS 18.
    private var model: AnyObject?

    override init(frame: CGRect) {
        super.init(frame: frame)
        isUserInteractionEnabled = false
        guard #available(iOS 18.0, tvOS 18.0, *) else { return }
        let model = MeshModel()
        let content = UIHostingConfiguration { MeshContent(model: model) }.margins(.all, 0)
            .makeContentView()
        content.frame = bounds
        content.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        addSubview(content)
        self.model = model
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        nil
    }

    func update(_ props: MeshGradientViewProps) {
        let old = mesh
        let new = Mesh(props)
        guard new != old else { return }
        mesh = new
        guard #available(iOS 18.0, tvOS 18.0, *), let model = model as? MeshModel else {
            layer.contents = new?.picture()
            return
        }
        let moves =
            old != nil && old?.columns == new?.columns && old?.points.count == new?.points.count
            && !UIAccessibility.isReduceMotionEnabled
        let seconds = moves ? Double(props.transitionMs ?? 0) / 1000 : 0
        withAnimation(seconds > 0 ? .easeInOut(duration: seconds) : nil) { model.mesh = new }
    }
}

@available(iOS 18.0, tvOS 18.0, *)
@Observable
private final class MeshModel {
    var mesh: Mesh?
}

@available(iOS 18.0, tvOS 18.0, *)
private struct MeshContent: View {
    let model: MeshModel

    var body: some View {
        if let mesh = model.mesh {
            MeshGradient(
                width: mesh.columns, height: mesh.rows, points: mesh.points,
                colors: mesh.colors.map(Color.init(uiColor:)))
        }
    }
}

/// The points of a grid and their colors, row by row.
private struct Mesh: Equatable {
    let columns: Int
    let points: [SIMD2<Float>]
    let colors: [UIColor]

    var rows: Int { colors.count / columns }

    /// Nothing when the colors or points do not fill the grid.
    init?(_ props: MeshGradientViewProps) {
        let columns = Int(props.columns)
        let colors = props.colors.compactMap(UIColor.init(hex:))
        guard columns >= 2, colors.count == props.colors.count, colors.count >= columns * 2,
            colors.count % columns == 0, props.points.map({ $0.count == colors.count }) ?? true
        else { return nil }
        self.columns = columns
        self.colors = colors
        let last = SIMD2(Float(columns - 1), Float(colors.count / columns - 1))
        points =
            props.points?.map { SIMD2($0.x, $0.y) }
            ?? colors.indices.map { SIMD2(Float($0 % columns), Float($0 / columns)) / last }
    }

    /// The gradient as a small picture, which the layer stretches smoothly.
    func picture() -> CGImage? {
        let side = 96
        let steps = 12
        let across = (columns - 1) * steps + 1
        let down = (rows - 1) * steps + 1
        let values = colors.map { color -> SIMD4<Float> in
            var (red, green, blue, alpha): (CGFloat, CGFloat, CGFloat, CGFloat) = (0, 0, 0, 0)
            color.getRed(&red, green: &green, blue: &blue, alpha: &alpha)
            return SIMD4(Float(red), Float(green), Float(blue), Float(alpha))
        }
        var pixels = [UInt8](repeating: 0, count: side * side * 4)
        let vertices = (0..<across * down).map { index in
            let (x, y) = (index % across, index / across)
            let point = sample(points, x, y, steps) * Float(side) - 0.5
            return (point, sample(values, x, y, steps).clamped(lowerBound: .zero, upperBound: .one))
        }
        func fill(_ a: Int, _ b: Int, _ c: Int) {
            let (p, q, r) = (vertices[a].0, vertices[b].0, vertices[c].0)
            let area = (q.x - p.x) * (r.y - p.y) - (r.x - p.x) * (q.y - p.y)
            let low = pointwiseMin(pointwiseMin(p, q), r).rounded(.up)
            let high = pointwiseMax(pointwiseMax(p, q), r).rounded(.down)
            guard area != 0, high.x >= 0, high.y >= 0, low.x < Float(side), low.y < Float(side),
                low.x <= high.x, low.y <= high.y
            else { return }
            for y in Int(max(low.y, 0))...Int(min(high.y, Float(side - 1))) {
                for x in Int(max(low.x, 0))...Int(min(high.x, Float(side - 1))) {
                    let at = SIMD2(Float(x), Float(y))
                    let second = ((at.x - p.x) * (r.y - p.y) - (r.x - p.x) * (at.y - p.y)) / area
                    let third = ((q.x - p.x) * (at.y - p.y) - (at.x - p.x) * (q.y - p.y)) / area
                    guard second >= -0.001, third >= -0.001, second + third <= 1.001 else {
                        continue
                    }
                    let color =
                        vertices[a].1 * (1 - second - third) + vertices[b].1 * second
                        + vertices[c].1 * third
                    for channel in 0..<4 {
                        // The picture keeps colors multiplied with their alpha.
                        let value = channel == 3 ? color.w : color[channel] * color.w
                        pixels[(y * side + x) * 4 + channel] = UInt8(
                            max(0, min(255, value * 255 + 0.5)))
                    }
                }
            }
        }
        for row in 0..<down - 1 {
            for column in 0..<across - 1 {
                let corner = row * across + column
                fill(corner, corner + 1, corner + across)
                fill(corner + 1, corner + across + 1, corner + across)
            }
        }
        return CGDataProvider(data: Data(pixels) as CFData).flatMap {
            CGImage(
                width: side, height: side, bitsPerComponent: 8, bitsPerPixel: 32,
                bytesPerRow: side * 4, space: CGColorSpaceCreateDeviceRGB(),
                bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.premultipliedLast.rawValue),
                provider: $0, decode: nil, shouldInterpolate: true, intent: .defaultIntent)
        }
    }

    /// The value `x` and `y` steps into the grid, on a Catmull-Rom surface through its values.
    private func sample<V: SIMD>(_ values: [V], _ x: Int, _ y: Int, _ steps: Int) -> V
    where V.Scalar == Float {
        let column = min(x / steps, columns - 2)
        let row = min(y / steps, rows - 2)
        let across = weights(Float(x - column * steps) / Float(steps))
        let down = weights(Float(y - row * steps) / Float(steps))
        var sum = V.zero
        for i in 0..<4 {
            for j in 0..<4 {
                sum += value(values, column + j - 1, row + i - 1) * (down[i] * across[j])
            }
        }
        return sum
    }

    /// A value of the grid, which goes on straight past its edges.
    private func value<V: SIMD>(_ values: [V], _ column: Int, _ row: Int) -> V
    where V.Scalar == Float {
        if column < 0 { return value(values, 0, row) * 2 - value(values, 1, row) }
        if column >= columns {
            return value(values, columns - 1, row) * 2 - value(values, columns - 2, row)
        }
        if row < 0 { return value(values, column, 0) * 2 - value(values, column, 1) }
        if row >= rows {
            return value(values, column, rows - 1) * 2 - value(values, column, rows - 2)
        }
        return values[row * columns + column]
    }

    private func weights(_ t: Float) -> SIMD4<Float> {
        let first = ((2 - t) * t - 1) * t / 2
        let second = ((3 * t - 5) * t * t + 2) / 2
        let third = ((4 - 3 * t) * t + 1) * t / 2
        return SIMD4(first, second, third, (t - 1) * t * t / 2)
    }
}
