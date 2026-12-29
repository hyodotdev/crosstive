//! Spec of the WebViews module: declarations only.

use std::collections::HashMap;

use crosstive::Json;

/// Shows web pages inside the app: `WKWebView` on iOS, Android's `WebView`, and
/// a frame on the web. For a page that is not yours, such as a sign-in or an
/// article, prefer `@crosstive/web-browser`: it is the user's own browser.
#[crosstive::module(name = "WebViews", kind = "platform", platforms(android, ios, web))]
pub trait WebViews {
    /// Opens a link from `link_left` outside the view: in the app it is for,
    /// or in the browser. Reads the `intent:` links payment and sign-in pages
    /// use on Android. Returns whether something opened it. A browser does not
    /// tell, so on the web `true` means that it was asked to.
    async fn open_link(&self, url: String) -> Result<bool, WebViewsError>;

    /// The cookies web views send to `url`.
    #[crosstive::platforms(android, ios)]
    async fn cookies(&self, url: String) -> Result<Vec<WebCookie>, WebViewsError>;

    /// Keeps `cookie` for web views, as if the page at `url` had set it. Call
    /// it before the view loads the page.
    #[crosstive::platforms(android, ios)]
    async fn set_cookie(&self, url: String, cookie: NewCookie) -> Result<(), WebViewsError>;

    /// Deletes what pages keep on the device, such as when the user signs out:
    /// all of `data`, or everything unless given.
    #[crosstive::platforms(android, ios)]
    async fn clear_data(&self, data: Option<Vec<WebData>>);
}

/// A web page. Give it a size with `style`.
#[crosstive::view(name = "WebView", props = WebViewProps)]
#[crosstive::platforms(android, ios, web)]
pub trait WebView {
    /// Loads the page again, also after `failed`.
    fn reload(&self);

    /// Stops loading. Does nothing on the web.
    fn stop(&self);

    /// Goes to the page before. Does nothing on the web, where a frame does
    /// not tell its history.
    fn go_back(&self);

    /// Goes to the page the user went back from. Does nothing on the web.
    fn go_forward(&self);

    /// Runs JavaScript in the page, once it is loaded. To get a value back, let it call
    /// `crosstive.postMessage(value)`. On the web it runs only in a page
    /// from `html`.
    fn run_script(&self, script: String);

    /// Sends `data` to the page, once it is loaded, where it arrives as a
    /// message event of `window` with the value in `event.data`. Dropped when the page is not
    /// of `message_origins`.
    fn post_message(&self, data: Json);

    /// Something about the page changed, such as its address or how much of it
    /// is loaded. Not sent on the web.
    #[crosstive::event]
    fn changed(&self) -> WebPage;

    /// A page is loaded, with its pictures.
    #[crosstive::event]
    fn loaded(&self) -> WebLoad;

    /// A page did not load, or its process ended. The view is empty then,
    /// except for `Http`, where it shows what the server sent. On the web only
    /// sent for a `url` that is not a web address.
    #[crosstive::event]
    fn failed(&self) -> WebFailure;

    /// The page called `crosstive.postMessage(value)`.
    #[crosstive::event]
    fn message_received(&self) -> WebMessage;

    /// The page wants to go somewhere the view does not: another app, a site
    /// that is not in `opens`, or a window of its own. The app decides what
    /// happens. Not sent on the web.
    #[crosstive::event]
    fn link_left(&self) -> WebLink;

    /// The page offers a file. Save it with `@crosstive/transfer`. Not sent on
    /// the web, where the browser saves it.
    #[crosstive::event]
    fn download_started(&self) -> WebDownload;

    /// How high the page is, in points, once it is known and whenever it
    /// changes. Give the view this height to show the whole page without its
    /// own scrolling. On the web only for a page from `html`.
    #[crosstive::event]
    fn sized(&self) -> WebSize;
}

/// What a web view shows, and what its pages may do.
#[crosstive::record]
pub struct WebViewProps {
    /// The page: an `https://` or `http://` address, or a `file://` one of a
    /// file of the app. A new value loads the new page.
    pub url: Option<String>,
    /// HTTP headers for the first request of `url`, such as `Authorization`.
    /// The page's own requests do not have them. Not on the web.
    pub headers: Option<HashMap<String, String>>,
    /// The page itself, instead of `url`.
    pub html: Option<String>,
    /// The address `html` counts as, for its relative links. It may use what
    /// that site keeps on the device, so name only a site of yours. Without
    /// one the page can keep nothing.
    pub base_url: Option<String>,
    /// JavaScript that runs in every page before the page's own, but not in
    /// the frames of a page. On the web only in a page from `html`.
    pub script: Option<String>,
    /// Whether pages run JavaScript. `true` unless set. With `false`, `script`,
    /// `run_script`, and `sized` work on iOS only.
    pub java_script: Option<bool>,
    /// The sites the user may go to in the view, besides the one of `url`:
    /// such as `https://example.com`, or `https://*.example.com` for all below
    /// it. Links to others go to `link_left`. Every site unless set. Not on
    /// the web.
    pub opens: Option<Vec<String>>,
    /// Whether a link that wants a window of its own opens in this view. With
    /// `false` it goes to `link_left`. `true` unless set. On the web such a
    /// link always opens a new tab.
    pub opens_windows: Option<bool>,
    /// The sites that may send messages to the app and get them from it,
    /// written as in `opens`. The site of `url`, or the page from `html`,
    /// unless set.
    pub message_origins: Option<Vec<String>>,
    /// What pages may use once the user allowed the app to. Nothing unless
    /// set. The app also declares the permission in `crosstive.json`.
    pub allows: Option<Vec<WebPermission>>,
    /// Whether the system's way back, a swipe from the edge on iOS and the
    /// back button or gesture on Android, goes to the page before while there
    /// is one. The swipe does not go back to a page from `html`, which
    /// `go_back` does. `false` unless set.
    pub goes_back: Option<bool>,
    /// Whether pulling the page down loads it again. `false` unless set. Not
    /// on the web.
    pub pull_to_refresh: Option<bool>,
    /// Whether media with sound may start without a tap. `false` unless set.
    /// Later values do nothing on iOS.
    pub autoplays: Option<bool>,
    /// Whether the user can zoom, where the page allows it. `true` unless set.
    /// Not on the web.
    pub zooms: Option<bool>,
    /// Whether the page scrolls inside the view. `true` unless set.
    pub scrolls: Option<bool>,
    /// Whether the view shows what is behind it where the page has no
    /// background. `false` unless set.
    pub transparent: Option<bool>,
    /// Whether pages keep cookies and other data on the device after the view
    /// is gone. `true` unless set. Later values do nothing. Not on the web.
    pub keeps_data: Option<bool>,
    /// Text added to the browser's name in requests, such as `MyApp/1.2`, so a
    /// site can tell it is in the app. Later values do nothing. Not on the
    /// web.
    pub app_name: Option<String>,
    /// The browser's whole name in requests, instead of the system's. Not on
    /// the web.
    pub user_agent: Option<String>,
    /// Whether frames of other sites may use their cookies, as some payment
    /// pages need. `false` unless set. iOS never allows it.
    pub third_party_cookies_android: Option<bool>,
    /// Whether Safari's or Chrome's developer tools can open the page. On
    /// Android it counts for every web view of the app. `true` in a debug
    /// build unless set. Not on the web.
    pub inspectable: Option<bool>,
}

/// The page a view shows.
#[crosstive::record]
pub struct WebPage {
    /// Its address, or empty before the first page and for `html`.
    pub url: String,
    /// Its title, or empty.
    pub title: String,
    /// Whether it is loading.
    pub loading: bool,
    /// How much of it is loaded, from `0` to `1`.
    pub progress: f64,
    /// Whether `go_back` has a page to go to.
    pub can_go_back: bool,
    /// Whether `go_forward` has a page to go to.
    pub can_go_forward: bool,
}

/// A page that is loaded.
#[crosstive::record]
pub struct WebLoad {
    /// Its address, or empty for `html`. On the web the address the app gave,
    /// also after the user went to another page.
    pub url: String,
}

/// A page that is not there.
#[crosstive::record]
pub struct WebFailure {
    /// The address that failed.
    pub url: String,
    /// What went wrong.
    pub reason: WebFailureReason,
    /// The HTTP status, for `Http`.
    pub status: Option<u32>,
    /// What the system says about it, for a log.
    pub message: String,
}

/// Why a page is not there.
#[crosstive::enumeration]
pub enum WebFailureReason {
    /// The server could not be reached: the device has no connection, no
    /// server has this name, or it does not answer.
    Network,
    /// There is no such file.
    NotFound,
    /// The server took too long.
    TimedOut,
    /// The connection is not safe: its certificate is wrong, or the system
    /// does not allow `http://`.
    Insecure,
    /// The server answered with an error, such as 404.
    Http,
    /// The page used too much memory, and the system ended it. Load it again
    /// with `reload`.
    Stopped,
    /// Something else.
    Failed,
}

/// A value from the page.
#[crosstive::record]
pub struct WebMessage {
    /// What the page sent: anything JSON can hold.
    pub data: Json,
    /// The site that sent it, such as `https://example.com`, or `null` as text
    /// for a page from `html`.
    pub origin: String,
}

/// A place the view does not go to.
#[crosstive::record]
pub struct WebLink {
    /// Its address, such as `mailto:hi@example.com` or `intent://...`.
    pub url: String,
    /// Why the view does not go there.
    pub reason: WebLinkReason,
}

/// Why a view does not go to a link.
#[crosstive::enumeration]
pub enum WebLinkReason {
    /// It is for another app: not an `https://` or `http://` address.
    App,
    /// The site is not in `opens`.
    Site,
    /// It wants a window of its own, and `opens_windows` is `false`.
    Window,
}

/// A file a page offers.
#[crosstive::record]
pub struct WebDownload {
    /// Where it is.
    pub url: String,
    /// The name the server or the address gives it.
    pub file_name: String,
    /// Its MIME type, when the server says so.
    pub mime_type: Option<String>,
    /// Its size, when the server says so.
    pub size: Option<f64>,
    /// The browser's name to send when the app gets the file.
    pub user_agent: Option<String>,
}

/// How big a page is.
#[crosstive::record]
pub struct WebSize {
    /// The height of its content, in points.
    pub height: f64,
}

/// Something a page may use.
#[crosstive::enumeration]
pub enum WebPermission {
    /// The camera. iOS needs `NSCameraUsageDescription`, Android
    /// `android.permission.CAMERA`.
    Camera,
    /// The microphone. iOS needs `NSMicrophoneUsageDescription`, Android
    /// `android.permission.RECORD_AUDIO` and
    /// `android.permission.MODIFY_AUDIO_SETTINGS`.
    Microphone,
    /// Where the device is. Android needs
    /// `android.permission.ACCESS_COARSE_LOCATION`. iOS asks the user itself,
    /// also without this, when the app has
    /// `NSLocationWhenInUseUsageDescription`.
    Location,
}

/// A cookie to keep.
#[crosstive::record]
pub struct NewCookie {
    /// Its name.
    pub name: String,
    /// Its value.
    pub value: String,
    /// The site it is for, with all below it. Only the host of the address
    /// unless set.
    pub domain: Option<String>,
    /// The part of the site it is for. `/` unless set.
    pub path: Option<String>,
    /// When it ends, in milliseconds since 1970. When the app closes unless
    /// set. The system keeps none for more than 400 days.
    pub expires_at: Option<f64>,
    /// Whether only `https://` pages get it. `false` unless set.
    pub secure: Option<bool>,
    /// Whether scripts in the page cannot read it. `false` unless set.
    pub http_only: Option<bool>,
}

/// A cookie a page gets. An old Android System WebView tells only its name
/// and value.
#[crosstive::record]
pub struct WebCookie {
    /// Its name.
    pub name: String,
    /// Its value.
    pub value: String,
    /// The site it is for, with all below it. `None` when it is only for its
    /// host.
    pub domain: Option<String>,
    /// The part of the site it is for.
    pub path: Option<String>,
    /// When it ends, in milliseconds since 1970. `None` when it ends with the
    /// app.
    pub expires_at: Option<f64>,
    /// Whether only `https://` pages get it.
    pub secure: Option<bool>,
    /// Whether scripts in the page cannot read it.
    pub http_only: Option<bool>,
}

/// Something pages keep on the device.
#[crosstive::enumeration]
pub enum WebData {
    /// Cookies.
    Cookies,
    /// What pages store, such as `localStorage` and databases.
    Storage,
    /// Copies of pages and pictures that make them load faster.
    Cache,
}

/// Why a WebViews operation failed.
#[crosstive::error]
pub enum WebViewsError {
    /// It is not an address, or for a cookie not an `https://` or `http://`
    /// one, or its name, value, or domain is not one a cookie of this address
    /// can have.
    InvalidInput {
        /// Which value, and why.
        message: String,
    },
    /// The device has no web view, such as while Android updates it.
    Unavailable,
}
