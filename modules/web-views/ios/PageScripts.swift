/// The JavaScript the view adds to its pages.
enum PageScripts {
    /// The name of the message handler, `window.webkit.messageHandlers.crosstive`.
    static let handler = "crosstive"

    /// Gives every frame `crosstive.postMessage`, and tells the page's height.
    static let bridge = """
        (() => {
          const port = window.webkit.messageHandlers.\(handler);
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

    /// Runs the app's `script` in a function of its own.
    static func own(_ script: String) -> String { "(() => {\n\(script)\n})();" }

    /// Tells the page not to zoom, which WebKit then follows.
    static let noZoom = """
        addEventListener('DOMContentLoaded', () => {
          const add = (meta) => (meta.content += (meta.content && ',') + 'maximum-scale=1,user-scalable=no');
          const meta = document.querySelector('meta[name=viewport]');
          add(meta ?? document.head.appendChild(Object.assign(document.createElement('meta'), {name: 'viewport'})));
        });
        """

    /// Hands `json` to the page as a `message` event.
    static func message(_ json: String) -> String {
        "window.dispatchEvent(new MessageEvent('message', {data: \(json)}));"
    }
}
