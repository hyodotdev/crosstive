package io.github.hyodotdev.crosstive.webviews

import android.net.Uri

/** The site of an address or a frame: the scheme, the host, and the port when it is not the usual one. */
internal class Site private constructor(
    private val scheme: String,
    private val host: String,
    private val port: Int
) {
    override fun toString() = "$scheme://$host" + if (port == USUAL) "" else ":$port"

    override fun equals(other: Any?) = other is Site && toString() == other.toString()

    override fun hashCode() = toString().hashCode()

    // Whether one of `rules` names this site: `https://example.com`, `https://*.example.com` for
    // every site below it, or `*`.
    fun matches(rules: List<String>) = rules.any { rule ->
        if (rule == "*") return@any true
        val exact = rule.replace("://*.", "://")
        val named = of(exact) ?: return@any false
        named.scheme == scheme &&
            named.port == port &&
            if (exact == rule) host == named.host else host.endsWith("." + named.host)
    }

    companion object {
        private const val USUAL = -1

        /** The site of [address], or `null` when it has none, such as a page from `html` without `baseUrl`. */
        fun of(address: String?): Site? {
            val uri = address?.let(Uri::parse)?.normalizeScheme() ?: return null
            val scheme = uri.scheme?.takeIf { it in WEB } ?: return null
            val host = uri.host?.lowercase()?.takeIf { it.isNotEmpty() } ?: return null
            val usual = if (scheme == "https") 443 else 80
            return Site(scheme, host, if (uri.port == usual) USUAL else uri.port)
        }

        val WEB = setOf("http", "https")
    }
}
