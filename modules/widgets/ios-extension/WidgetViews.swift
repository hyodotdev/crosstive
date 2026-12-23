import SwiftUI
import WidgetKit

/// One widget of the app. The build writes a call for each of `widgets` in
/// `crosstive.json`.
@MainActor
func appWidget(_ name: String, title: String, description: String, sizes: [WidgetFamily])
    -> some WidgetConfiguration
{
    StaticConfiguration(kind: name, provider: StoredWidgets(name: name)) { entry in
        WidgetView(title: title, entry: entry)
    }
    .configurationDisplayName(title)
    .description(description)
    .supportedFamilies(sizes)
}

struct WidgetEntry: TimelineEntry {
    let date: Date
    let widget: StoredWidget?
}

struct StoredWidgets: TimelineProvider {
    let name: String

    func placeholder(in context: Context) -> WidgetEntry { entry() }

    func getSnapshot(in context: Context, completion: @escaping (WidgetEntry) -> Void) {
        completion(entry())
    }

    /// The app reloads the timeline when it shows something else.
    func getTimeline(in context: Context, completion: @escaping (Timeline<WidgetEntry>) -> Void) {
        let now = entry()
        let later = Set((now.widget?.faces ?? []).compactMap(\.from)).filter { $0 > now.date }
        let entries = later.sorted().map { WidgetEntry(date: $0, widget: now.widget) }
        completion(Timeline(entries: [now] + entries, policy: .never))
    }

    private func entry() -> WidgetEntry {
        WidgetEntry(date: Date(), widget: StoredWidget.load(name))
    }
}

private struct WidgetView: View {
    let title: String
    let entry: WidgetEntry

    @Environment(\.widgetFamily) private var family
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        let face = entry.widget?.face(for: family.name, at: entry.date)
        content(face)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: alignment)
            .widgetURL(face?.url.flatMap(URL.init(string:)))
            .onWidgetBackground(padding: family.isOnLockScreen ? 0 : 16) { background(face) }
    }

    @ViewBuilder
    private func content(_ face: StoredWidget.Face?) -> some View {
        if let face {
            VStack(alignment: .leading, spacing: family.isOnLockScreen ? 1 : 6) {
                ForEach(face.rows.indices, id: \.self) { index in
                    RowView(row: face.rows[index], links: family.hasLinks)
                }
            }
        } else {
            Text(title).font(.headline).multilineTextAlignment(.center)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
    }

    private var alignment: Alignment { family.isOnLockScreen ? .center : .topLeading }

    @ViewBuilder
    private func background(_ face: StoredWidget.Face?) -> some View {
        if !family.isOnLockScreen {
            let dark = scheme == .dark ? face?.backgroundDark : nil
            Color(hex: dark ?? face?.background) ?? Color(uiColor: .systemBackground)
            if let picture = UIImage(stored: face?.picture) {
                // In the overlay, a picture that is too large does not widen the widget.
                Color.clear.overlay { Image(uiImage: picture).resizable().scaledToFill() }.clipped()
            }
        }
    }
}

private struct RowView: View {
    let row: StoredWidget.Row
    let links: Bool

    var body: some View {
        HStack(spacing: 8) {
            ForEach(row.items.indices, id: \.self) { index in
                if row.align == "apart", index > 0 { Spacer(minLength: 0) }
                item(row.items[index])
            }
        }
        .frame(maxWidth: .infinity, alignment: alignment)
        .frame(maxHeight: row.fill == true ? .infinity : nil)
        // Texts of the other rows get their lines before this one gets the height that is left.
        .layoutPriority(row.fill == true ? -1 : 0)
    }

    @ViewBuilder
    private func item(_ item: StoredWidget.Item) -> some View {
        let view = ItemView(item: item, alignment: textAlignment)
        if links, let url = item.url.flatMap(URL.init(string:)) {
            Link(destination: url) { view }
        } else {
            view
        }
    }

    private var alignment: Alignment {
        switch row.align {
        case "center": .center
        case "end": .trailing
        default: .leading
        }
    }

    private var textAlignment: TextAlignment {
        switch row.align {
        case "center": .center
        case "end": .trailing
        default: .leading
        }
    }
}

private struct ItemView: View {
    let item: StoredWidget.Item
    let alignment: TextAlignment

    @Environment(\.colorScheme) private var scheme

    var body: some View {
        if let text = item.text {
            Text(text).font(font(15)).lineLimit(item.lines ?? 1)
                .multilineTextAlignment(alignment).foregroundStyle(color ?? .primary)
        } else if let symbol = item.symbol {
            Image(systemName: symbol).font(font(24)).foregroundStyle(color ?? .primary)
        } else if let picture = UIImage(stored: item.picture) {
            let side = item.size ?? 40
            Image(uiImage: picture).resizable().scaledToFit().frame(height: side)
                .clipShape(RoundedRectangle(cornerRadius: side / 6))
        } else if let until = item.until {
            // A range must not end before it starts.
            let now = Date()
            time(
                Text(timerInterval: min(now, until)...until, countsDown: true),
                hasHours: until.timeIntervalSince(now) >= 3600)
        } else if let since = item.since {
            time(Text(timerInterval: since...Date.distantFuture, countsDown: false), hasHours: true)
        } else if let progress = item.progress {
            if item.ring == true {
                Ring(progress: progress, tint: color ?? .accentColor)
                    .frame(width: item.size ?? 40, height: item.size ?? 40)
            } else {
                Bar(progress: progress, tint: color ?? .accentColor).frame(height: item.size ?? 6)
            }
        }
    }

    /// Without a width a running time takes all the room there is.
    private func time(_ text: Text, hasHours: Bool) -> some View {
        text.font(font(15).monospacedDigit()).lineLimit(1).multilineTextAlignment(alignment)
            .foregroundStyle(color ?? .primary)
            .frame(maxWidth: (item.size ?? 15) * (hasHours ? 4.6 : 3.2))
    }

    private func font(_ size: Double) -> Font {
        let weight: Font.Weight =
            switch item.weight {
            case "bold": .bold
            case "medium": .medium
            default: .regular
            }
        return .system(size: item.size ?? size, weight: weight)
    }

    private var color: Color? {
        Color(hex: scheme == .dark ? item.colorDark ?? item.color : item.color)
    }
}

private struct Bar: View {
    let progress: Double
    let tint: Color

    var body: some View {
        GeometryReader { space in
            ZStack(alignment: .leading) {
                Capsule().fill(tint.opacity(0.25))
                Capsule().fill(tint).frame(width: space.size.width * progress)
            }
        }
    }
}

private struct Ring: View {
    let progress: Double
    let tint: Color

    var body: some View {
        GeometryReader { space in
            let line = space.size.width / 8
            ZStack {
                Circle().stroke(tint.opacity(0.25), lineWidth: line)
                Circle().trim(from: 0, to: progress)
                    .stroke(tint, style: StrokeStyle(lineWidth: line, lineCap: .round))
                    .rotationEffect(.degrees(-90))
            }
            .padding(line / 2)
        }
    }
}

extension View {
    /// iOS 17 draws the background and the margins of a widget by itself.
    @ViewBuilder
    fileprivate func onWidgetBackground(
        padding: Double, @ViewBuilder _ background: () -> some View
    ) -> some View {
        if #available(iOS 17, *) {
            containerBackground(for: .widget, content: background)
        } else {
            self.padding(padding).background(content: background)
        }
    }
}

extension WidgetFamily {
    /// The name of the size in `StoredWidget`.
    fileprivate var name: String {
        switch self {
        case .systemSmall: "small"
        case .systemMedium: "medium"
        case .systemLarge: "large"
        case .systemExtraLarge: "extra-large"
        case .accessoryCircular: "lock-circle"
        case .accessoryRectangular: "lock-rectangle"
        case .accessoryInline: "lock-line"
        default: ""
        }
    }

    fileprivate var isOnLockScreen: Bool { name.hasPrefix("lock-") }

    /// A small widget and one on the Lock Screen take a tap as a whole.
    fileprivate var hasLinks: Bool { !isOnLockScreen && self != .systemSmall }
}

extension Color {
    fileprivate init?(hex: String?) {
        guard let hex, let value = UInt32(hex.dropFirst(), radix: 16) else { return nil }
        let part = { (shift: UInt32) in Double(value >> shift & 0xff) / 255 }
        self.init(red: part(16), green: part(8), blue: part(0))
    }
}

extension UIImage {
    fileprivate convenience init?(stored name: String?) {
        guard let name, let directory = StoredWidget.pictures() else { return nil }
        self.init(contentsOfFile: directory.appendingPathComponent(name).path)
    }
}
