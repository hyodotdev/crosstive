import SwiftUI
import WidgetKit

@main
struct AppWidgets: WidgetBundle {
    var body: some Widget {
        WaterHomeWidget()
    }
}

struct WaterHomeWidget: Widget {
    var body: some WidgetConfiguration {
        appWidget(
            "Water", title: "Water", description: "The glasses you drank today.",
            sizes: [.systemSmall, .systemMedium, .systemLarge, .accessoryCircular])
    }
}
