import AlarmKit
import SwiftUI
import WidgetKit

typealias Attributes = AlarmAttributes<CrosstiveAlarm>

/// Draws the time that a timer or a snooze has left. The system draws an alarm
/// that rings by itself.
@main
struct AlarmWidget: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: Attributes.self) { context in
            HStack(spacing: 12) {
                Mark(state: context.state).font(.title2)
                Title(attributes: context.attributes, state: context.state)
                    .frame(maxWidth: .infinity, alignment: .leading)
                Remaining(state: context.state).font(.title.weight(.semibold))
            }
            .foregroundStyle(context.attributes.tintColor)
            .padding(16)
        } dynamicIsland: { context in
            DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    Mark(state: context.state).font(.title2)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    Remaining(state: context.state).font(.title2.weight(.semibold))
                }
                DynamicIslandExpandedRegion(.center) {
                    Title(attributes: context.attributes, state: context.state)
                }
            } compactLeading: {
                Mark(state: context.state)
            } compactTrailing: {
                Remaining(state: context.state).font(.caption.weight(.semibold))
            } minimal: {
                Mark(state: context.state)
            }
            .keylineTint(context.attributes.tintColor)
        }
    }
}

private struct Mark: View {
    let state: AlarmPresentationState

    var body: some View {
        if case .paused = state.mode {
            Image(systemName: "pause.fill")
        } else {
            Image(systemName: "timer")
        }
    }
}

private struct Title: View {
    let attributes: Attributes
    let state: AlarmPresentationState

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(attributes.presentation.alert.title).font(.headline).foregroundStyle(.primary)
            if case .paused = state.mode, let paused = attributes.metadata?.paused {
                Text(paused).font(.subheadline).foregroundStyle(.secondary)
            }
        }
        .lineLimit(1)
    }
}

/// The time that is left, which runs by itself.
private struct Remaining: View {
    let state: AlarmPresentationState

    var body: some View {
        Group {
            switch state.mode {
            case .countdown(let countdown):
                Text(
                    timerInterval: min(.now, countdown.fireDate)...countdown.fireDate,
                    countsDown: true)
            case .paused(let paused):
                let left = paused.totalCountdownDuration - paused.previouslyElapsedDuration
                Text(
                    Duration.seconds(left),
                    format: .time(pattern: left >= 3600 ? .hourMinuteSecond : .minuteSecond))
            default:
                EmptyView()
            }
        }
        .monospacedDigit()
        .multilineTextAlignment(.trailing)
        .lineLimit(1)
        // Without a width a running time takes all the room there is.
        .frame(maxWidth: 110, alignment: .trailing)
    }
}
