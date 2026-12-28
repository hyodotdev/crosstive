//! Spec of the WebBrowser module: declarations only.

/// Shows a web page inside the app with the system's browser, and runs a
/// sign-in that returns to the app. Implemented in Swift and Kotlin:
/// `SFSafariViewController` and `ASWebAuthenticationSession` on iOS, Custom
/// Tabs and Auth Tab on Android; and in TypeScript on the web.
#[crosstive::module(name = "WebBrowser", kind = "platform", platforms(android, ios, web))]
pub trait WebBrowser {
    /// Opens an `https://` or `http://` page over the app and waits until the
    /// user closes it or `dismiss` is called. The page shares the browser's
    /// cookies on Android and the web; on iOS it keeps the app's own. On
    /// the web it opens a new tab and returns at once.
    async fn open(&self, url: String, options: BrowserOptions) -> Result<(), WebBrowserError>;

    /// Closes the page `open` shows, and ends a running `authenticate`,
    /// which then returns `None`. Does nothing when neither runs. Android
    /// cannot close a Custom Tab, so it brings the app back in front of it.
    #[crosstive::platforms(android, ios)]
    async fn dismiss(&self) -> Result<(), WebBrowserError>;

    /// Opens a sign-in page and waits until it goes to `redirect_url`,
    /// then returns that URL with its query. `None` means the user closed
    /// the page. `redirect_url` is a URL of the app's own scheme, such as
    /// `myapp://auth`, or an `https://` link the app owns.
    async fn authenticate(
        &self,
        url: String,
        redirect_url: String,
        options: AuthOptions,
    ) -> Result<Option<String>, WebBrowserError>;

    /// Tells the browser a page will be opened soon, so it loads faster.
    /// Does nothing where the system has no such call.
    #[crosstive::platforms(android)]
    async fn warm_up_android(&self, url: Option<String>) -> Result<(), WebBrowserError>;
}

/// How the page looks.
#[crosstive::record]
pub struct BrowserOptions {
    /// Color of the bars on Android and on iOS before 26, as `#RRGGBB`.
    pub toolbar_color: Option<String>,
    /// Color of the buttons on iOS before 26, as `#RRGGBB`.
    pub controls_color: Option<String>,
    /// Whether Reader shows at once when the page has it. iOS only.
    pub reader_mode: Option<bool>,
    /// Whether the bars shrink while the page scrolls. `true` unless set.
    pub bar_collapsing: Option<bool>,
    /// Whether Android shows the page's title. `true` unless set.
    pub show_title: Option<bool>,
    /// How iOS shows the page. `Sheet` unless set.
    pub presentation: Option<BrowserPresentation>,
}

/// How iOS shows the page.
#[crosstive::enumeration]
pub enum BrowserPresentation {
    /// A sheet the user can pull down.
    Sheet,
    /// The whole screen.
    FullScreen,
}

/// How a sign-in runs.
#[crosstive::record]
pub struct AuthOptions {
    /// Whether the page starts without the browser's cookies, so nobody
    /// is signed in and iOS shows no alert first. `false` unless set.
    /// The web ignores it, and so do some browsers on Android.
    pub ephemeral: Option<bool>,
}

/// Why a WebBrowser operation failed.
#[crosstive::error]
pub enum WebBrowserError {
    /// The app is not on screen, or a page is already open.
    Busy,
    /// The URL is not one the browser opens: `open` takes `https://` and
    /// `http://`.
    InvalidUrl,
    /// An option has a value the module cannot use, such as a color that
    /// is not `#RRGGBB`.
    InvalidOption {
        /// Which option, and why.
        message: String,
    },
    /// The device has no browser that can show the page, or the browser
    /// blocked the new window.
    Unavailable,
    /// The system reported a failure.
    Failed {
        /// What it reported.
        message: String,
    },
}
