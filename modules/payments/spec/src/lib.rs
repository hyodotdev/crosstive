//! Spec of the Payments module: declarations only.

use std::collections::HashMap;

/// Takes a payment with a card the user keeps in the phone: Apple Pay and
/// Google Pay. The app gets an encrypted card, and its server charges it with a
/// payment provider. Implemented in Swift with PassKit, and in Kotlin with
/// Google's wallet library.
#[crosstive::module(name = "Payments", kind = "platform", platforms(android, ios))]
pub trait Payments {
    /// Whether the user can pay with Apple Pay or Google Pay. Show a
    /// `PayButton` for `Ready` and `NeedsCard` only.
    async fn readiness(&self, options: Option<ReadinessOptions>) -> PayReadiness;

    /// Shows the payment sheet. Resolves with the card once the user agrees, or
    /// with `None` when they close the sheet. Call `finish` when your server
    /// charged the card.
    async fn pay(&self, request: PaymentRequest) -> Result<Option<Payment>, PaymentsError>;

    /// Tells whether the server charged the card. Apple's sheet waits for it and
    /// shows a check mark or a failure; Google's is closed already. Resolves
    /// once no sheet shows. Does nothing when none waits.
    async fn finish(&self, paid: bool);

    /// Opens Apple Wallet, where the user adds a card. Google's sheet asks for
    /// one itself.
    #[crosstive::platforms(ios)]
    async fn add_card_ios(&self);
}

/// The button of Apple Pay or Google Pay, in the look that Apple and Google ask
/// for. It fills the size its style gives it.
#[crosstive::view(name = "PayButton", props = PayButtonProps)]
pub trait PayButton {
    /// The user pressed it. Call `pay`.
    #[crosstive::event]
    fn pressed(&self);
}

/// How a pay button looks.
#[crosstive::record]
pub struct PayButtonProps {
    /// What it says, in the user's language. `Plain` unless set.
    pub title: Option<PayButtonTitle>,
    /// Its colors. The ones that stand out from the light or dark appearance
    /// unless set.
    pub color: Option<PayButtonColor>,
    /// How round its corners are, in points. Apple's and Google's own unless
    /// set.
    pub corner_radius: Option<f64>,
}

/// What a pay button says beside the mark.
#[crosstive::enumeration]
pub enum PayButtonTitle {
    /// Only the mark.
    Plain,
    /// "Buy with".
    Buy,
    /// "Book with".
    Book,
    /// "Check out with".
    Checkout,
    /// "Donate with".
    Donate,
    /// "Order with".
    Order,
    /// "Pay with", or "Continue with" on iOS.
    Pay,
    /// "Subscribe with".
    Subscribe,
}

/// The colors of a pay button.
#[crosstive::enumeration]
pub enum PayButtonColor {
    /// For a light background.
    Black,
    /// For a dark background.
    White,
}

/// What `readiness` looks for.
#[crosstive::record]
pub struct ReadinessOptions {
    /// The cards your payment provider takes. Every one unless set.
    pub networks: Option<Vec<CardNetwork>>,
    /// Asks Google's test environment, which any app may use.
    pub test_android: Option<bool>,
}

/// Whether the user can pay with the phone.
#[crosstive::enumeration]
pub enum PayReadiness {
    /// A card is there.
    Ready,
    /// The phone can pay, and the user has no fitting card yet.
    NeedsCard,
    /// The phone cannot, or the user may not.
    Unavailable,
}

/// The companies whose cards an app takes.
#[crosstive::enumeration]
pub enum CardNetwork {
    /// American Express.
    Amex,
    /// Discover.
    Discover,
    /// Interac, in Canada.
    Interac,
    /// JCB.
    Jcb,
    /// Mastercard.
    Mastercard,
    /// UnionPay, on iOS only.
    UnionPay,
    /// Visa.
    Visa,
}

/// What the user pays, and to whom.
#[crosstive::record]
pub struct PaymentRequest {
    /// Who gets the money, as the sheet shows it.
    pub merchant_name: String,
    /// The country where the payment is processed, such as `KR`.
    pub country: String,
    /// The currency, such as `KRW`.
    pub currency: String,
    /// What the user pays in all, such as `"12.50"`. A text, so no cent is lost.
    pub total: String,
    /// What the total is made of, such as the goods and the shipping.
    pub items: Option<Vec<PaymentItem>>,
    /// The cards your payment provider takes. Every one unless set.
    pub networks: Option<Vec<CardNetwork>>,
    /// Asks for the user's email address.
    pub needs_email: Option<bool>,
    /// Asks for the user's phone number.
    pub needs_phone_number: Option<bool>,
    /// Asks for the address the card belongs to.
    pub needs_billing_address: Option<bool>,
    /// Asks where to send the goods.
    pub needs_shipping_address: Option<bool>,
    /// What Apple Pay needs. `pay` fails on iOS without it.
    pub apple: Option<ApplePay>,
    /// What Google Pay needs. `pay` fails on Android without it.
    pub google: Option<GooglePay>,
}

/// One line of a payment.
#[crosstive::record]
pub struct PaymentItem {
    /// What it is.
    pub label: String,
    /// What it costs, such as `"9.50"`. A discount begins with `-`.
    pub amount: String,
}

/// Your account at Apple.
#[crosstive::record]
pub struct ApplePay {
    /// The merchant ID from Apple's developer site, such as
    /// `merchant.com.example.shop`. The app has it in `ios.entitlements` too.
    pub merchant_id: String,
}

/// Your account at the payment provider and at Google.
#[crosstive::record]
pub struct GooglePay {
    /// What your payment provider tells you to pass to Google, such as `gateway`
    /// and `gatewayMerchantId`.
    pub gateway: HashMap<String, String>,
    /// Your ID from the Google Pay console. A real payment needs it.
    pub merchant_id: Option<String>,
    /// Pays in Google's test environment, where no card is charged.
    pub test: Option<bool>,
}

/// A card that the user agreed to pay with.
#[crosstive::record]
pub struct Payment {
    /// The encrypted card. Send it to your server, which gives it to the payment
    /// provider.
    pub token: String,
    /// The card for a receipt, such as `Visa 1234`.
    pub card: String,
    /// The company of the card, as Apple or Google names it, such as `VISA`.
    pub network: String,
    /// The email address, if the request asked for it.
    pub email: Option<String>,
    /// The phone number, if the request asked for it.
    pub phone_number: Option<String>,
    /// The address the card belongs to, if the request asked for it.
    pub billing_address: Option<PostalAddress>,
    /// Where to send the goods, if the request asked for it.
    pub shipping_address: Option<PostalAddress>,
}

/// Where someone lives.
#[crosstive::record]
pub struct PostalAddress {
    /// The person's name.
    pub name: String,
    /// The street and house, on one or more lines.
    pub street: String,
    /// The city.
    pub city: String,
    /// The state or province.
    pub region: String,
    /// The postal code.
    pub postal_code: String,
    /// The country, such as `KR`.
    pub country: String,
}

/// Why a payment failed.
#[crosstive::error]
pub enum PaymentsError {
    /// The phone cannot pay, or the user may not, as `readiness` tells.
    Unavailable,
    /// A sheet shows already, or the app is not in front.
    Busy,
    /// Something in the request is missing or wrong.
    InvalidInput {
        /// What.
        message: String,
    },
    /// Apple or Google refused, such as for a merchant ID the app does not have.
    Failed {
        /// What it reported.
        message: String,
    },
}
