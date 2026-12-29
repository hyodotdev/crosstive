import CrosstiveRuntime
import DeclaredAgeRange
import UIKit

/// The Swift implementation of the AgeRange module.
final class AgeRangeModule: AgeRangeSpec {
    init() {}

    func requirements() async throws(AgeRangeError) -> [AgeRequirement] {
        guard #available(iOS 26.2, *) else { return [] }
        do {
            guard #available(iOS 26.4, *) else {
                return try await AgeRangeService.shared.isEligibleForAgeFeatures ? [.ageRange] : []
            }
            let required = try await AgeRangeService.shared.requiredRegulatoryFeatures
            var requirements: [AgeRequirement] = []
            if required.contains(.declaredAgeRangeRequired) { requirements.append(.ageRange) }
            if required.contains(.significantAppChangeRequiresAdultNotification) {
                requirements.append(.updateNotice)
            }
            if required.contains(.significantAppChangeRequiresParentalConsent) {
                requirements.append(.parentalConsent)
            }
            return requirements
        } catch { throw .init(error) }
    }

    func request(ages: [UInt32]) async throws(AgeRangeError) -> UserAge? {
        let gates = Set(ages).sorted().map(Int.init)
        guard (1...3).contains(gates.count),
            zip(gates, gates.dropFirst()).allSatisfy({ $1 - $0 >= 2 })
        else { throw .invalidInput(message: "Give 1 to 3 ages, each 2 or more apart.") }
        guard #available(iOS 26, *) else { throw .unavailable }
        guard let host = await AppScreen.ready() else { throw .busy }
        do {
            let response = try await AgeRangeService.shared.requestAgeRange(
                ageGates: gates[0], gates.dropFirst().first, gates.dropFirst(2).first, in: host)
            guard case .sharing(let range) = response else { return nil }
            return UserAge(range, gates: gates)
        } catch AgeRangeService.Error.notAvailable {
            // The user closed the question.
            return nil
        } catch {
            // Xcode 26 does not know the names of iOS 27.
            #if compiler(>=6.4)
                // The user shares no age with any app.
                if case AgeRangeService.Error.declinedOnboarding = error { return nil }
            #endif
            throw .init(error)
        }
    }

    func showUpdateNoticeIOS(description: String) async throws(AgeRangeError) {
        guard #available(iOS 26.4, *) else { throw .unavailable }
        guard let scene = await AppScreen.ready()?.view.window?.windowScene else {
            throw .busy
        }
        do {
            try await AgeRangeService.shared.showSignificantUpdateAcknowledgment(
                in: scene, updateDescription: description)
        } catch { throw .init(error) }
    }
}

@available(iOS 26, *)
extension UserAge {
    fileprivate init(_ range: AgeRangeService.AgeRange, gates: [Int]) {
        let atLeast = range.lowerBound ?? 0
        self.init(
            atLeast: UInt32(atLeast),
            // The next of the ages that were asked for, so it means the same as on Android.
            under: range.upperBound == nil ? nil : gates.first { $0 > atLeast }.map(UInt32.init),
            source: range.ageRangeDeclaration.map(AgeSource.init),
            limitsCommunicationIOS: range.activeParentalControls.contains(.communicationLimits),
            changeApprovalAndroid: nil,
            installIdAndroid: nil)
    }
}

@available(iOS 26, *)
extension AgeSource {
    fileprivate init(_ declaration: AgeRangeService.AgeRangeDeclaration) {
        switch declaration {
        case .selfDeclared: self = .user
        case .guardianDeclared: self = .guardian
        // Every other one names a check, such as an ID card or a payment.
        default: self = .verified
        }
    }
}

extension AgeRangeError {
    fileprivate init(_ error: any Error) {
        guard #available(iOS 26, *), let error = error as? AgeRangeService.Error else {
            self = .failed(message: error.localizedDescription)
            return
        }
        #if compiler(>=6.4)
            if case .network = error {
                self = .network
                return
            }
        #endif
        self = .failed(message: error.localizedDescription)
    }
}
