import SwiftUI
import WidgetKit

@main
struct AppWidgets: WidgetBundle {
    var body: some Widget {
        StepsHomeWidget()
        DoorHomeWidget()
    }
}

struct StepsHomeWidget: Widget {
    var body: some WidgetConfiguration {
        appWidget(
            "Steps", title: "Steps \\(\"today\")", description: "How far you've walked.",
            sizes: [.systemMedium, .systemSmall, .accessoryCircular])
    }
}

struct DoorHomeWidget: Widget {
    var body: some WidgetConfiguration {
        appWidget(
            "Door", title: "Door", description: "",
            sizes: [.accessoryInline])
    }
}
