import Foundation
import UIKit

extension [WidgetFace] {
    /// The same rules as `check` in the Kotlin implementation.
    func check() throws(WidgetsError) {
        try require(!isEmpty, "There is no face.")
        for face in self {
            try require(face.sizes?.isEmpty != true, "`sizes` is empty.")
            try require(isColor(face.background), "`background` is not a `#RRGGBB`.")
            try require(isColor(face.backgroundDark), "`backgroundDark` is not a `#RRGGBB`.")
            try require(isLink(face.url), "`\(face.url ?? "")` is not a URL.")
            for item in face.rows.flatMap(\.items) { try item.check() }
        }
    }
}

extension WidgetItem {
    fileprivate func check() throws(WidgetsError) {
        let kinds = [
            text != nil, symbol != nil || imageUri != nil, untilMs != nil, sinceMs != nil,
            progress != nil,
        ]
        try require(
            kinds.filter { $0 }.count == 1,
            "An item needs one of `text`, `symbol`, `imageUri`, `untilMs`, `sinceMs`, and `progress`."
        )
        try require(progress.map { (0...1).contains($0) } ?? true, "`progress` goes from 0 to 1.")
        try require(size.map { (1...400).contains($0) } ?? true, "`size` goes from 1 to 400.")
        try require(lines != 0, "`lines` is 1 or more.")
        try require(isColor(color), "`color` is not a `#RRGGBB`.")
        try require(isColor(colorDark), "`colorDark` is not a `#RRGGBB`.")
        try require(isLink(url), "`\(url ?? "")` is not a URL.")
    }

    fileprivate func stored() async throws(WidgetsError) -> StoredWidget.Item {
        var picture: String?
        if symbol == nil, let imageUri {
            picture = try await WidgetPictures.store(imageUri, largestSide: (size ?? 40) * 3)
        }
        return StoredWidget.Item(
            text: text, symbol: symbol, picture: picture, until: untilMs.map(Date.init(ms:)),
            since: sinceMs.map(Date.init(ms:)), progress: progress, ring: ring, size: size,
            weight: weight?.name, color: color, colorDark: colorDark, lines: lines.map(Int.init),
            url: url)
    }
}

extension WidgetFace {
    func stored() async throws(WidgetsError) -> StoredWidget.Face {
        var picture: String?
        if let backgroundUri {
            // As wide as the largest widget of an iPhone, which has three pixels for a point.
            picture = try await WidgetPictures.store(backgroundUri, largestSide: 1092)
        }
        var stored = StoredWidget.Face(
            sizes: sizes?.map(\.name), from: fromMs.map(Date.init(ms:)), rows: [],
            background: background, backgroundDark: backgroundDark, picture: picture, url: url)
        for row in rows {
            var items: [StoredWidget.Item] = []
            for item in row.items { items.append(try await item.stored()) }
            stored.rows.append(.init(items: items, align: row.align?.name, fill: row.fill))
        }
        return stored
    }
}

extension WidgetSize {
    fileprivate var name: String {
        switch self {
        case .small: "small"
        case .medium: "medium"
        case .large: "large"
        case .extraLarge: "extra-large"
        case .lockCircle: "lock-circle"
        case .lockRectangle: "lock-rectangle"
        case .lockLine: "lock-line"
        }
    }
}

extension WidgetAlign {
    fileprivate var name: String {
        switch self {
        case .start: "start"
        case .center: "center"
        case .end: "end"
        case .apart: "apart"
        }
    }
}

extension WidgetWeight {
    fileprivate var name: String {
        switch self {
        case .regular: "regular"
        case .medium: "medium"
        case .bold: "bold"
        }
    }
}

extension Date {
    fileprivate init(ms: Double) { self.init(timeIntervalSince1970: ms / 1000) }
}

private func require(_ holds: Bool, _ message: String) throws(WidgetsError) {
    if !holds { throw .invalidContent(message: message) }
}

private func isColor(_ text: String?) -> Bool {
    text?.wholeMatch(of: "#[0-9A-Fa-f]{6}") ?? true
}

private func isLink(_ text: String?) -> Bool {
    text.map { URL(string: $0)?.scheme != nil } ?? true
}

extension String {
    fileprivate func wholeMatch(of pattern: String) -> Bool {
        range(of: "^\(pattern)$", options: .regularExpression) != nil
    }
}
