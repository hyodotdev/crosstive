import CrosstiveRuntime
import PassKit

/// The Swift implementation of the Payments module.
final class PaymentsModule: PaymentsSpec, Sendable {
    /// The sheet that shows, or waits for `finish`.
    @MainActor private var sheet: PaymentSheet?
    private let reloads = Stops()

    init() {}

    func readiness(options: ReadinessOptions?) async -> PayReadiness {
        guard PKPaymentAuthorizationController.canMakePayments() else { return .unavailable }
        let networks = Self.networks(options?.networks)
        return PKPaymentAuthorizationController.canMakePayments(usingNetworks: networks)
            ? .ready : .needsCard
    }

    func pay(request: PaymentRequest) async throws(PaymentsError) -> Payment? {
        guard PKPaymentAuthorizationController.canMakePayments() else { throw .unavailable }
        let system = try Self.system(request)
        return try await show(system)
    }

    @MainActor
    private func show(_ request: PKPaymentRequest) async throws(PaymentsError) -> Payment? {
        let call = CallOrder.current
        guard await AppScreen.ready() != nil, sheet == nil, !reloads.came(after: call) else {
            throw .busy
        }
        let sheet = PaymentSheet(request)
        self.sheet = sheet
        sheet.onClosed = { [weak self, weak sheet] in
            if self?.sheet === sheet { self?.sheet = nil }
        }
        return try await sheet.show()
    }

    func finish(paid: Bool) async { await sheet?.finish(paid) }

    func addCardIOS() async { await MainActor.run { PKPassLibrary().openPaymentSetup() } }

    /// A sheet of the last JavaScript would wait for an answer that never comes.
    func javaScriptStopped() {
        reloads.add()
        Task { @MainActor in await sheet?.cancel() }
    }

    // MARK: The request

    private static func system(_ request: PaymentRequest) throws(PaymentsError) -> PKPaymentRequest
    {
        guard let apple = request.apple else {
            throw .invalidInput(message: "`apple` is missing, which Apple Pay needs.")
        }
        let system = PKPaymentRequest()
        system.merchantIdentifier = apple.merchantId
        system.countryCode = request.country
        system.currencyCode = request.currency
        system.supportedNetworks = networks(request.networks)
        system.merchantCapabilities = .threeDSecure
        var items: [PKPaymentSummaryItem] = []
        for item in request.items ?? [] {
            items.append(PKPaymentSummaryItem(label: item.label, amount: try amount(item.amount)))
        }
        // Apple shows the last line as the total, and who gets it.
        let total = try amount(request.total)
        items.append(PKPaymentSummaryItem(label: request.merchantName, amount: total))
        system.paymentSummaryItems = items
        var contact: Set<PKContactField> = []
        if request.needsEmail == true { contact.insert(.emailAddress) }
        if request.needsPhoneNumber == true { contact.insert(.phoneNumber) }
        if request.needsShippingAddress == true { contact.formUnion([.postalAddress, .name]) }
        system.requiredShippingContactFields = contact
        if request.needsBillingAddress == true {
            system.requiredBillingContactFields = [.postalAddress, .name]
        }
        return system
    }

    private static func amount(_ text: String) throws(PaymentsError) -> NSDecimalNumber {
        guard text.range(of: #"^-?\d+(\.\d+)?\z"#, options: .regularExpression) != nil else {
            throw .invalidInput(message: "`\(text)` is no amount such as `12.50`.")
        }
        return NSDecimalNumber(string: text, locale: Locale(identifier: "en_US_POSIX"))
    }

    private static func networks(_ networks: [CardNetwork]?) -> [PKPaymentNetwork] {
        guard let networks else { return PKPaymentRequest.availableNetworks() }
        return networks.map {
            switch $0 {
            case .amex: .amex
            case .discover: .discover
            case .interac: .interac
            case .jcb: .JCB
            case .mastercard: .masterCard
            case .unionPay: .chinaUnionPay
            case .visa: .visa
            }
        }
    }
}
