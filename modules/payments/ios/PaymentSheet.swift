import Contacts
import PassKit

/// One payment sheet, from the moment it shows until it is gone.
@MainActor
final class PaymentSheet: NSObject {
    var onClosed: () -> Void = {}
    private let controller: PKPaymentAuthorizationController
    private var answer: CheckedContinuation<Result<Payment?, PaymentsError>, Never>?
    /// Tells Apple's sheet how the charge went.
    private var result: ((PKPaymentAuthorizationResult) -> Void)?
    private var closing: [CheckedContinuation<Void, Never>] = []

    init(_ request: PKPaymentRequest) {
        controller = PKPaymentAuthorizationController(paymentRequest: request)
        super.init()
        controller.delegate = self
    }

    func show() async throws(PaymentsError) -> Payment? {
        try await withCheckedContinuation { continuation in
            answer = continuation
            Task {
                if await !controller.present() {
                    respond(
                        .failure(
                            .failed(
                                message: "Apple Pay refused the request. Check the merchant ID in "
                                    + "`apple.merchantId` and in `ios.entitlements`.")))
                    close()
                }
            }
        }.get()
    }

    /// Resolves once the sheet is gone.
    func finish(_ paid: Bool) async {
        guard let result else { return }
        self.result = nil
        await withCheckedContinuation { continuation in
            closing.append(continuation)
            result(PKPaymentAuthorizationResult(status: paid ? .success : .failure, errors: nil))
        }
    }

    /// Takes the sheet away, also when the user has not paid yet.
    func cancel() async {
        guard result == nil else { return await finish(false) }
        await controller.dismiss()
        respond(.success(nil))
        close()
    }

    private func respond(_ result: Result<Payment?, PaymentsError>) {
        answer?.resume(returning: result)
        answer = nil
    }

    private func close() {
        result = nil
        onClosed()
        for waiting in closing { waiting.resume() }
        closing = []
    }
}

extension PaymentSheet: @MainActor PKPaymentAuthorizationControllerDelegate {
    func paymentAuthorizationController(
        _ controller: PKPaymentAuthorizationController, didAuthorizePayment payment: PKPayment,
        handler completion: @escaping (PKPaymentAuthorizationResult) -> Void
    ) {
        // The user tries again after a failure, and then the app has no more question open.
        guard answer != nil else {
            return completion(PKPaymentAuthorizationResult(status: .failure, errors: nil))
        }
        result = completion
        respond(.success(Payment(payment)))
    }

    func paymentAuthorizationControllerDidFinish(_ controller: PKPaymentAuthorizationController) {
        controller.dismiss {
            Task { @MainActor in
                self.respond(.success(nil))
                self.close()
            }
        }
    }
}

extension Payment {
    init(_ payment: PKPayment) {
        let method = payment.token.paymentMethod
        self.init(
            token: String(decoding: payment.token.paymentData, as: UTF8.self),
            card: method.displayName ?? "",
            network: method.network?.rawValue ?? "",
            email: payment.shippingContact?.emailAddress,
            phoneNumber: payment.shippingContact?.phoneNumber?.stringValue,
            billingAddress: payment.billingContact.flatMap(PostalAddress.init),
            shippingAddress: payment.shippingContact.flatMap(PostalAddress.init))
    }
}

extension PostalAddress {
    init?(_ contact: PKContact) {
        guard let address = contact.postalAddress else { return nil }
        let name = contact.name.map {
            PersonNameComponentsFormatter.localizedString(from: $0, style: .default)
        }
        self.init(
            name: name ?? "", street: address.street, city: address.city, region: address.state,
            postalCode: address.postalCode, country: address.isoCountryCode.uppercased())
    }
}
