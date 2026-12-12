//! Spec of the Application module: declarations only.

/// What the installed app says about itself. Implemented in Swift and Kotlin.
/// On the web, what `crosstive.json` gave the iOS app when the page was built.
#[crosstive::module(name = "Application", kind = "platform")]
pub trait Application {
    /// Bundle identifier or package name, such as `dev.example.myapp`.
    fn id(&self) -> String;

    /// Version people see, such as `1.2.0`.
    fn version(&self) -> String;

    /// Build number or version code, such as `42`.
    fn build(&self) -> String;
}
