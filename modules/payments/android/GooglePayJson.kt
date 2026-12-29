package io.github.hyodotdev.crosstive.payments

import org.json.JSONArray
import org.json.JSONObject

/** What Google Pay takes and answers, which is JSON of version 2.0. */
internal object GooglePayJson {
    private val AMOUNT = Regex("-?\\d+(\\.\\d+)?")

    fun readiness(networks: List<CardNetwork>?, needsCard: Boolean): String = base()
        .put("allowedPaymentMethods", JSONArray().put(card(networks)))
        .put("existingPaymentMethodRequired", needsCard)
        .toString()

    /** The cards for the button, which shows the last digits of the user's own. */
    fun cards(): String = JSONArray().put(card(null)).toString()

    fun request(request: PaymentRequest, google: GooglePay): String {
        val card = card(request.networks)
        val parameters = card.getJSONObject("parameters")
        if (request.needsBillingAddress == true) {
            parameters.put("billingAddressRequired", true)
                .put("billingAddressParameters", JSONObject().put("format", "FULL"))
        }
        // Google has the phone number only with an address.
        if (request.needsPhoneNumber == true && request.needsShippingAddress != true) {
            val address = parameters.optJSONObject("billingAddressParameters") ?: JSONObject()
            parameters.put("billingAddressRequired", true)
                .put("billingAddressParameters", address.put("phoneNumberRequired", true))
        }
        card.put(
            "tokenizationSpecification",
            JSONObject().put("type", "PAYMENT_GATEWAY").put("parameters", JSONObject(google.gateway.toMap()))
        )
        val merchant = JSONObject().put("merchantName", request.merchantName)
        google.merchantId?.let { merchant.put("merchantId", it) }
        val result = base()
            .put("merchantInfo", merchant)
            .put("allowedPaymentMethods", JSONArray().put(card))
            .put("transactionInfo", transaction(request))
            .put("emailRequired", request.needsEmail == true)
        if (request.needsShippingAddress == true) {
            result.put("shippingAddressRequired", true).put(
                "shippingAddressParameters",
                JSONObject().put("phoneNumberRequired", request.needsPhoneNumber == true)
            )
        }
        return result.toString()
    }

    fun payment(json: String, request: PaymentRequest): Payment {
        val data = JSONObject(json)
        val method = data.getJSONObject("paymentMethodData")
        val info = method.getJSONObject("info")
        val billing = info.optJSONObject("billingAddress")
        val shipping = data.optJSONObject("shippingAddress")
        return Payment(
            token = method.getJSONObject("tokenizationData").getString("token"),
            card = method.optString("description"),
            network = info.getString("cardNetwork"),
            email = data.text("email"),
            phoneNumber = shipping?.text("phoneNumber") ?: billing?.text("phoneNumber"),
            // It is also there when only the phone number was asked for.
            billingAddress = billing?.takeIf { request.needsBillingAddress == true }?.let(::address),
            shippingAddress = shipping?.let(::address)
        )
    }

    private fun base() = JSONObject().put("apiVersion", 2).put("apiVersionMinor", 0)

    private fun card(networks: List<CardNetwork>?): JSONObject {
        val names = (networks ?: CardNetwork.entries).mapNotNull {
            when (it) {
                CardNetwork.AMEX -> "AMEX"
                CardNetwork.DISCOVER -> "DISCOVER"
                CardNetwork.INTERAC -> "INTERAC"
                CardNetwork.JCB -> "JCB"
                CardNetwork.MASTERCARD -> "MASTERCARD"
                CardNetwork.UNION_PAY -> null
                CardNetwork.VISA -> "VISA"
            }
        }
        return JSONObject().put("type", "CARD").put(
            "parameters",
            JSONObject()
                .put("allowedAuthMethods", JSONArray(listOf("PAN_ONLY", "CRYPTOGRAM_3DS")))
                .put("allowedCardNetworks", JSONArray(names))
        )
    }

    private fun transaction(request: PaymentRequest): JSONObject {
        val result = JSONObject()
            .put("countryCode", request.country)
            .put("currencyCode", request.currency)
            .put("totalPriceStatus", "FINAL")
            .put("totalPrice", amount(request.total))
        val items = request.items.orEmpty()
        if (items.isEmpty()) return result
        val lines = items.map {
            JSONObject()
                .put("label", it.label)
                .put("type", "LINE_ITEM")
                .put("price", amount(it.amount))
        }
        // Google wants a name for the total beside lines.
        return result.put("displayItems", JSONArray(lines)).put("totalPriceLabel", request.merchantName)
    }

    private fun amount(text: String): String = if (AMOUNT.matches(text)) {
        text
    } else {
        throw PaymentsError.InvalidInput("`$text` is no amount such as `12.50`.")
    }

    private fun address(json: JSONObject) = PostalAddress(
        name = json.optString("name"),
        street = listOf("address1", "address2", "address3").mapNotNull { json.text(it) }.joinToString("\n"),
        city = json.optString("locality"),
        region = json.optString("administrativeArea"),
        postalCode = json.optString("postalCode"),
        country = json.optString("countryCode")
    )

    private fun JSONObject.text(key: String): String? =
        if (isNull(key)) null else optString(key).ifEmpty { null }
}
