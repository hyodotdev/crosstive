import CryptoKit
import DeviceCheck
import Foundation

/// The Swift implementation of the AppIntegrity module, with App Attest.
final class AppIntegrityModule: AppIntegritySpec {
    init() {}

    private let service = DCAppAttestService.shared

    func isAvailable() -> Bool { service.isSupported }

    func createKeyIOS() async throws(AppIntegrityError) -> String {
        do { return try await service.generateKey() } catch { throw .init(error) }
    }

    func attestKeyIOS(keyId: String, challenge: Data) async throws(AppIntegrityError) -> String {
        do {
            return try await service.attestKey(keyId, clientDataHash: challenge.sha256)
                .base64EncodedString()
        } catch { throw .init(error) }
    }

    func signIOS(keyId: String, data: Data) async throws(AppIntegrityError) -> String {
        do {
            return try await service.generateAssertion(keyId, clientDataHash: data.sha256)
                .base64EncodedString()
        } catch { throw .init(error) }
    }
}

extension Data {
    fileprivate var sha256: Data { Data(SHA256.hash(data: self)) }
}

extension AppIntegrityError {
    fileprivate init(_ error: any Error) {
        switch (error as? DCError)?.code {
        case .featureUnsupported: self = .unavailable
        // An ID that is no key's is an invalid input.
        case .invalidKey, .invalidInput: self = .invalidKey
        case .serverUnavailable: self = .network
        default: self = .failed(message: error.localizedDescription)
        }
    }
}
