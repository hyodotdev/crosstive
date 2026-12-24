//! The `file://` URIs apps name files with.

use std::path::{Path, PathBuf};

/// Bytes a URI may hold as they are.
fn is_plain(byte: u8) -> bool {
    byte.is_ascii_alphanumeric() || b"-._~/!$&'()*+,;=:@".contains(&byte)
}

/// The `file://` URI of a path.
pub fn uri(path: &Path) -> String {
    let mut uri = String::from("file://");
    for byte in path.to_string_lossy().bytes() {
        if is_plain(byte) {
            uri.push(char::from(byte));
        } else {
            uri.push_str(&format!("%{byte:02X}"));
        }
    }
    uri
}

/// The absolute path a `file://` URI or a plain path names, or `None` when it
/// is neither.
pub fn path(uri: &str) -> Option<PathBuf> {
    let Some(encoded) = uri.strip_prefix("file://") else {
        return uri.starts_with('/').then(|| PathBuf::from(uri));
    };
    let mut bytes = Vec::with_capacity(encoded.len());
    let mut rest = encoded.bytes();
    while let Some(byte) = rest.next() {
        if byte != b'%' {
            bytes.push(byte);
            continue;
        }
        let mut digit = || char::from(rest.next()?).to_digit(16);
        bytes.push((digit()? * 16 + digit()?) as u8);
    }
    let decoded = String::from_utf8(bytes).ok()?;
    decoded.starts_with('/').then(|| PathBuf::from(decoded))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_path_comes_back_from_its_uri() {
        let there = Path::new("/a b/ü#?.txt");
        assert_eq!(uri(there), "file:///a%20b/%C3%BC%23%3F.txt");
        assert_eq!(path(&uri(there)).as_deref(), Some(there));
    }

    #[test]
    fn only_absolute_file_uris_and_paths_are_taken() {
        assert_eq!(path("/a"), Some(PathBuf::from("/a")));
        for wrong in [
            "",
            "a",
            "https://a/b",
            "file://a",
            "file:///%",
            "file:///%zz",
            "file:///%FF",
        ] {
            assert_eq!(path(wrong), None, "{wrong}");
        }
    }
}
