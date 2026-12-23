package io.github.hyodotdev.crosstive.webviews

import io.github.hyodotdev.crosstive.Json
import org.json.JSONArray
import org.json.JSONObject

/** The JavaScript the view adds to its pages. */
internal object PageScripts {
    /** The name of the object Android gives every frame. */
    const val PORT = "crosstivePort"

    /** Gives every frame `crosstive.postMessage`, and tells the page's height. */
    const val BRIDGE = """
        (() => {
          const port = window.$PORT;
          if (!port || window.crosstive) return;
          const {stringify} = JSON;
          const post = (kind, value) => port.postMessage(stringify([kind, value === undefined ? null : value]));
          Object.defineProperty(window, 'crosstive', {
            value: Object.freeze({postMessage: (value) => post('message', value)}),
          });
          if (window !== window.top) return;
          let last = -1;
          const measure = () => {
            const height = Math.ceil(document.documentElement?.getBoundingClientRect().height ?? 0);
            if (height !== last) post('height', (last = height));
          };
          addEventListener('DOMContentLoaded', () => {
            new ResizeObserver(measure).observe(document.documentElement);
            measure();
          });
        })();
    """

    /** Runs the app's `script` in a function of its own, in the page and not in its frames. */
    fun own(script: String) = "if (window === window.top) (() => {\n$script\n})();"

    /** Hands [data] to the page as a `message` event. */
    fun message(data: Json) = "window.dispatchEvent(new MessageEvent('message', {data: ${text(data)}}));"

    private fun text(data: Json): String = when (data) {
        Json.Null -> "null"

        is Json.Bool -> data.value.toString()

        is Json.Number -> if (data.value.isFinite()) JSONObject.numberToString(data.value) else "null"

        is Json.String -> JSONObject.quote(data.value)

        is Json.Array -> data.items.joinToString(",", "[", "]", transform = ::text)

        is Json.Object -> data.entries.entries.joinToString(",", "{", "}") { (key, value) ->
            // `__proto__` as a computed key is a key like any other.
            "[${JSONObject.quote(key)}]:${text(value)}"
        }
    }

    /** The value [read] holds, as `org.json` read it. */
    fun value(read: Any?): Json = when (read) {
        null, JSONObject.NULL -> Json.Null
        is JSONArray -> Json.Array(List(read.length()) { value(read.get(it)) })
        is JSONObject -> Json.Object(read.keys().asSequence().associateWith { value(read.get(it)) })
        else -> Json.from(read)
    }
}
