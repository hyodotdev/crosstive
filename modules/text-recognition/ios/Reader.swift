import Foundation
import Vision

/// Reads text with the system's Vision framework.
enum Reader {
    /// The languages the system reads.
    static var languages: [String] {
        if #available(iOS 18.0, tvOS 18.0, *) {
            RecognizeTextRequest().supportedRecognitionLanguages.map(\.minimalIdentifier)
        } else {
            (try? VNRecognizeTextRequest().supportedRecognitionLanguages()) ?? ["en-US"]
        }
    }

    static func read(_ picture: Picture, languages: [String]) async throws -> [TextLine] {
        if #available(iOS 18.0, tvOS 18.0, *) {
            var request = RecognizeTextRequest()
            request.recognitionLevel = .accurate
            request.usesLanguageCorrection = true
            request.recognitionLanguages = languages.map(Locale.Language.init)
            request.automaticallyDetectsLanguage = languages.count > 1
            return try await request.perform(on: picture.image).compactMap { line in
                line.topCandidates(1).first.map {
                    TextLine($0.string, $0.confidence, line.boundingBox.cgRect, in: picture.size)
                }
            }
        }
        // It works until it is done, so it must not hold up the thread of a task.
        return try await withCheckedThrowingContinuation { continuation in
            DispatchQueue.global(qos: .userInitiated).async {
                let request = VNRecognizeTextRequest()
                request.recognitionLevel = .accurate
                request.usesLanguageCorrection = true
                request.recognitionLanguages = languages
                if #available(iOS 16.0, tvOS 16.0, *) {
                    request.automaticallyDetectsLanguage = languages.count > 1
                }
                continuation.resume(
                    with: Result {
                        try VNImageRequestHandler(cgImage: picture.image).perform([request])
                        return (request.results ?? []).compactMap { line in
                            line.topCandidates(1).first.map {
                                TextLine(
                                    $0.string, $0.confidence, line.boundingBox, in: picture.size)
                            }
                        }
                    })
            }
        }
    }
}

extension TextLine {
    /// `box` is a part of the picture between 0 and 1, from its bottom left corner.
    fileprivate init(_ text: String, _ confidence: Float, _ box: CGRect, in size: CGSize) {
        self.init(
            text: text, confidence: Double(confidence),
            frame: TextFrame(
                x: box.minX * size.width, y: (1 - box.maxY) * size.height,
                width: box.width * size.width, height: box.height * size.height))
    }
}
