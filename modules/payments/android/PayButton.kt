package io.github.hyodotdev.crosstive.payments

import android.content.Context
import android.content.res.Configuration
import android.widget.FrameLayout
import com.google.android.gms.wallet.button.ButtonConstants.ButtonTheme
import com.google.android.gms.wallet.button.ButtonConstants.ButtonType
import com.google.android.gms.wallet.button.ButtonOptions
import com.google.android.gms.wallet.button.PayButton as GoogleButton

/** Google's own Google Pay button. */
class PayButton(context: Context) :
    FrameLayout(context),
    PayButtonSpec {
    override var events = PayButtonEvents()
    private var props: PayButtonProps? = null
    private var wasBlack = false

    override fun update(props: PayButtonProps) {
        if (props == this.props) return
        this.props = props
        show()
    }

    override fun onConfigurationChanged(configuration: Configuration) {
        super.onConfigurationChanged(configuration)
        follow()
    }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        follow()
    }

    /** The appearance may have changed, also while another screen was in front. */
    private fun follow() {
        val props = props ?: return
        if (isBlack(props.color) != wasBlack) show()
    }

    /** Google's button takes its look only once. */
    private fun show() {
        val props = props ?: return
        removeAllViews()
        wasBlack = isBlack(props.color)
        val options = ButtonOptions.newBuilder()
            .setButtonType(type(props.title ?: PayButtonTitle.PLAIN))
            .setButtonTheme(if (wasBlack) ButtonTheme.DARK else ButtonTheme.LIGHT)
            .setAllowedPaymentMethods(GooglePayJson.cards())
        props.cornerRadius?.let {
            options.setCornerRadius((it * resources.displayMetrics.density).toInt().coerceAtLeast(1))
        }
        val button = GoogleButton(context)
        button.initialize(options.build())
        button.setOnClickListener { events.pressed() }
        addView(button, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
    }

    private fun isBlack(color: PayButtonColor?): Boolean = when (color) {
        PayButtonColor.BLACK -> true

        PayButtonColor.WHITE -> false

        null -> {
            val night = resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK
            night != Configuration.UI_MODE_NIGHT_YES
        }
    }

    private fun type(title: PayButtonTitle): Int = when (title) {
        PayButtonTitle.PLAIN -> ButtonType.PLAIN
        PayButtonTitle.BUY -> ButtonType.BUY
        PayButtonTitle.BOOK -> ButtonType.BOOK
        PayButtonTitle.CHECKOUT -> ButtonType.CHECKOUT
        PayButtonTitle.DONATE -> ButtonType.DONATE
        PayButtonTitle.ORDER -> ButtonType.ORDER
        PayButtonTitle.PAY -> ButtonType.PAY
        PayButtonTitle.SUBSCRIBE -> ButtonType.SUBSCRIBE
    }
}
