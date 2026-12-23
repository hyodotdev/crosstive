import ActivityKit
import SwiftUI
import WidgetKit

typealias Content = CrosstiveActivity.ContentState

@main
struct LiveActivityWidget: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: CrosstiveActivity.self) { context in
            LockScreen(content: context.state)
                .widgetURL(context.state.link)
        } dynamicIsland: { context in
            let content = context.state
            return DynamicIsland {
                DynamicIslandExpandedRegion(.leading) { Mark(content: content, size: 40) }
                DynamicIslandExpandedRegion(.trailing) {
                    ShortText(content: content).font(.title3.weight(.semibold))
                }
                DynamicIslandExpandedRegion(.center) { Words(content: content) }
                DynamicIslandExpandedRegion(.bottom) {
                    VStack(spacing: 10) {
                        Bar(content: content)
                        Buttons(content: content)
                    }
                }
            } compactLeading: {
                Mark(content: content, size: 22)
            } compactTrailing: {
                ShortText(content: content).font(.caption.weight(.semibold))
            } minimal: {
                Mark(content: content, size: 22)
            }
            .keylineTint(content.tint)
            .widgetURL(content.link)
        }
    }
}

private struct LockScreen: View {
    let content: Content

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 12) {
                Mark(content: content, size: 40)
                Words(content: content).frame(maxWidth: .infinity, alignment: .leading)
                ShortText(content: content).font(.title3.weight(.semibold))
            }
            Bar(content: content)
            Buttons(content: content)
        }
        .padding(16)
    }
}

/// The picture, or the symbol, or nothing.
private struct Mark: View {
    let content: Content
    let size: CGFloat

    var body: some View {
        if let image = content.picture {
            Image(uiImage: image).resizable().scaledToFill()
                .frame(width: size, height: size)
                .clipShape(RoundedRectangle(cornerRadius: size / 5))
        } else if let symbol = content.symbol {
            Image(systemName: symbol)
                .font(.system(size: size * 0.6, weight: .semibold))
                .foregroundStyle(content.tint)
                .frame(minWidth: size, minHeight: size)
        }
    }
}

private struct Words: View {
    let content: Content

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(content.title).font(.headline).lineLimit(1)
            if let text = content.text {
                Text(text).font(.subheadline).foregroundStyle(.secondary).lineLimit(2)
            }
        }
    }
}

/// The app's few characters, or the time that runs.
private struct ShortText: View {
    let content: Content

    var body: some View {
        Group {
            if let text = content.shortText {
                Text(text)
            } else if let end = content.end {
                // A range must not end before it starts.
                timer(Text(timerInterval: min(.now, end)...end, countsDown: true), until: end)
            } else if let start = content.start {
                timer(
                    Text(timerInterval: start...Date.distantFuture, countsDown: false), until: nil)
            }
        }
        .foregroundStyle(content.tint)
        .lineLimit(1)
    }

    /// Without a width a running time takes all the room there is.
    private func timer(_ text: Text, until end: Date?) -> some View {
        let hours = end.map { $0.timeIntervalSinceNow >= 3600 } ?? false
        return text.monospacedDigit().multilineTextAlignment(.trailing)
            .frame(maxWidth: hours ? 76 : 54)
    }
}

private struct Bar: View {
    let content: Content

    var body: some View {
        if let progress = content.progress {
            HStack(spacing: 4) {
                let steps = max(content.steps ?? 1, 1)
                ForEach(0..<steps, id: \.self) { step in
                    Part(filled: progress * Double(steps) - Double(step), tint: content.tint)
                }
            }
            .frame(height: 6)
        } else if let start = content.start, let end = content.end, start < end {
            ProgressView(timerInterval: start...end, countsDown: false) {
            } currentValueLabel: {
            }
            .tint(content.tint)
        }
    }

    private struct Part: View {
        let filled: Double
        let tint: Color

        var body: some View {
            GeometryReader { space in
                ZStack(alignment: .leading) {
                    Capsule().fill(tint.opacity(0.25))
                    Capsule().fill(tint).frame(width: space.size.width * min(max(filled, 0), 1))
                }
            }
        }
    }
}

private struct Buttons: View {
    let content: Content

    var body: some View {
        if let buttons = content.buttons, !buttons.isEmpty {
            HStack(spacing: 8) {
                ForEach(buttons, id: \.self) { button in
                    if let url = URL(string: button.url) {
                        Link(destination: url) {
                            Text(button.title).font(.subheadline.weight(.semibold)).lineLimit(1)
                                .frame(maxWidth: .infinity).padding(.vertical, 8)
                                .foregroundStyle(content.tint)
                                .background(content.tint.opacity(0.2), in: Capsule())
                        }
                    }
                }
            }
        }
    }
}

extension Content {
    fileprivate var start: Date? { startedAtMs.map { Date(timeIntervalSince1970: $0 / 1000) } }
    fileprivate var end: Date? { endsAtMs.map { Date(timeIntervalSince1970: $0 / 1000) } }
    fileprivate var link: URL? { url.flatMap(URL.init(string:)) }

    fileprivate var picture: UIImage? {
        guard let image, let directory = CrosstiveActivity.directory() else { return nil }
        return UIImage(contentsOfFile: directory.appendingPathComponent(image).path)
    }

    fileprivate var tint: Color {
        guard let color, color.hasPrefix("#"),
            let value = UInt32(color.dropFirst().prefix(6), radix: 16)
        else { return .accentColor }
        let part = { (shift: UInt32) in Double(value >> shift & 0xff) / 255 }
        return Color(red: part(16), green: part(8), blue: part(0))
    }
}
