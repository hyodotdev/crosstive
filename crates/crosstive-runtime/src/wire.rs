//! The wire format for compound values crossing the native boundary.
//!
//! Numbers, strings, and bytes cross as plain arguments. Records, enums,
//! options, lists, maps, and `Json` cross as one byte buffer in this format, written
//! by generated code on one side and read by generated code on the other.
//!
//! Layout, little-endian and unaligned:
//!
//! | Type | Bytes |
//! | --- | --- |
//! | `bool` | one byte, `0` or `1` |
//! | integer, float | fixed width |
//! | `String` | `u32` byte length, UTF-8 |
//! | bytes | `u32` length, raw |
//! | `Option<T>` | one byte tag, then `T` when the tag is `1` |
//! | `Vec<T>` | `u32` count, then each item |
//! | `HashMap<String, T>` | `u32` count, then each key and value |
//! | record | each field in declaration order |
//! | enum, error | `u32` variant index, then that variant's fields |
//! | `Json` | one byte tag, then the value: `0` null, `1` false, `2` true, `3` an `f64`, `4` a `String`, `5` a `Vec<Json>`, `6` a `HashMap<String, Json>` |
//!
//! The format is internal: both sides are generated from the same IR and
//! ship together, so it carries no version or field tags.

use std::collections::HashMap;
use std::fmt;

/// A buffer did not hold what the generated reader expected.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WireError(pub &'static str);

impl fmt::Display for WireError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "malformed wire data: {}", self.0)
    }
}

impl std::error::Error for WireError {}

pub type Result<T> = std::result::Result<T, WireError>;

/// Appends values to a byte buffer.
#[derive(Debug, Default)]
pub struct Writer {
    buf: Vec<u8>,
}

macro_rules! write_number {
    ($($name:ident: $ty:ty),*) => {$(
        pub fn $name(&mut self, value: $ty) {
            self.buf.extend_from_slice(&value.to_le_bytes());
        }
    )*};
}

impl Writer {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn into_bytes(self) -> Vec<u8> {
        self.buf
    }

    write_number!(u8: u8, u16: u16, u32: u32, u64: u64, i8: i8, i16: i16, i32: i32, i64: i64, f32: f32, f64: f64);

    pub fn bool(&mut self, value: bool) {
        self.buf.push(u8::from(value));
    }

    /// Writes a length or count.
    pub fn len(&mut self, len: usize) {
        self.u32(u32::try_from(len).expect("wire values are limited to 4 GiB"));
    }

    pub fn string(&mut self, value: &str) {
        self.bytes(value.as_bytes());
    }

    pub fn bytes(&mut self, value: &[u8]) {
        self.len(value.len());
        self.buf.extend_from_slice(value);
    }

    pub fn option<T>(&mut self, value: &Option<T>, mut item: impl FnMut(&mut Self, &T)) {
        match value {
            Some(value) => {
                self.u8(1);
                item(self, value);
            }
            None => self.u8(0),
        }
    }

    pub fn list<T>(&mut self, values: &[T], mut item: impl FnMut(&mut Self, &T)) {
        self.len(values.len());
        for value in values {
            item(self, value);
        }
    }

    pub fn map<T>(&mut self, values: &HashMap<String, T>, mut item: impl FnMut(&mut Self, &T)) {
        self.len(values.len());
        for (key, value) in values {
            self.string(key);
            item(self, value);
        }
    }
}

/// Reads values from a byte buffer in the order they were written.
#[derive(Debug)]
pub struct Reader<'a> {
    data: &'a [u8],
}

macro_rules! read_number {
    ($($name:ident: $ty:ty),*) => {$(
        pub fn $name(&mut self) -> Result<$ty> {
            let bytes = self.take(size_of::<$ty>())?;
            Ok(<$ty>::from_le_bytes(bytes.try_into().expect("length checked")))
        }
    )*};
}

impl<'a> Reader<'a> {
    pub fn new(data: &'a [u8]) -> Self {
        Self { data }
    }

    fn take(&mut self, len: usize) -> Result<&'a [u8]> {
        if len > self.data.len() {
            return Err(WireError("buffer ended early"));
        }
        let (head, rest) = self.data.split_at(len);
        self.data = rest;
        Ok(head)
    }

    read_number!(u8: u8, u16: u16, u32: u32, u64: u64, i8: i8, i16: i16, i32: i32, i64: i64, f32: f32, f64: f64);

    pub fn bool(&mut self) -> Result<bool> {
        match self.u8()? {
            0 => Ok(false),
            1 => Ok(true),
            _ => Err(WireError("bool is not 0 or 1")),
        }
    }

    /// Reads a count and checks the buffer can hold that many items.
    fn count(&mut self) -> Result<usize> {
        let count = self.u32()? as usize;
        if count > self.data.len() {
            return Err(WireError("count exceeds the buffer"));
        }
        Ok(count)
    }

    pub fn string(&mut self) -> Result<String> {
        let bytes = self.bytes()?;
        String::from_utf8(bytes).map_err(|_| WireError("string is not UTF-8"))
    }

    pub fn bytes(&mut self) -> Result<Vec<u8>> {
        let len = self.u32()? as usize;
        Ok(self.take(len)?.to_vec())
    }

    pub fn option<T>(&mut self, item: impl FnOnce(&mut Self) -> Result<T>) -> Result<Option<T>> {
        match self.u8()? {
            0 => Ok(None),
            1 => item(self).map(Some),
            _ => Err(WireError("option tag is not 0 or 1")),
        }
    }

    pub fn list<T>(&mut self, mut item: impl FnMut(&mut Self) -> Result<T>) -> Result<Vec<T>> {
        let count = self.count()?;
        let mut values = Vec::with_capacity(count);
        for _ in 0..count {
            values.push(item(self)?);
        }
        Ok(values)
    }

    pub fn map<T>(
        &mut self,
        mut item: impl FnMut(&mut Self) -> Result<T>,
    ) -> Result<HashMap<String, T>> {
        let count = self.count()?;
        let mut values = HashMap::with_capacity(count);
        for _ in 0..count {
            let key = self.string()?;
            values.insert(key, item(self)?);
        }
        Ok(values)
    }

    /// Fails when bytes remain: the two sides disagree about the type.
    pub fn finish(self) -> Result<()> {
        if self.data.is_empty() {
            Ok(())
        } else {
            Err(WireError("unread bytes remain"))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn round_trips_every_shape() {
        let mut writer = Writer::new();
        writer.bool(true);
        writer.i64(-5);
        writer.u64(u64::MAX);
        writer.f32(1.5);
        writer.f64(-0.25);
        writer.string("한글 🙂");
        writer.bytes(&[0, 255, 7]);
        writer.option(&Some(9u16), |w, v| w.u16(*v));
        writer.option(&None::<u16>, |w, v| w.u16(*v));
        writer.list(&["a".to_owned(), "b".to_owned()], |w, v| w.string(v));
        let map = HashMap::from([("k".to_owned(), 3i32)]);
        writer.map(&map, |w, v| w.i32(*v));
        let bytes = writer.into_bytes();

        let mut reader = Reader::new(&bytes);
        assert!(reader.bool().unwrap());
        assert_eq!(reader.i64().unwrap(), -5);
        assert_eq!(reader.u64().unwrap(), u64::MAX);
        assert_eq!(reader.f32().unwrap(), 1.5);
        assert_eq!(reader.f64().unwrap(), -0.25);
        assert_eq!(reader.string().unwrap(), "한글 🙂");
        assert_eq!(reader.bytes().unwrap(), [0, 255, 7]);
        assert_eq!(reader.option(|r| r.u16()).unwrap(), Some(9));
        assert_eq!(reader.option(|r| r.u16()).unwrap(), None);
        assert_eq!(reader.list(|r| r.string()).unwrap(), ["a", "b"]);
        assert_eq!(reader.map(|r| r.i32()).unwrap(), map);
        reader.finish().unwrap();
    }

    #[test]
    fn layout_is_little_endian_with_u32_lengths() {
        let mut writer = Writer::new();
        writer.u16(0x0102);
        writer.string("ab");
        assert_eq!(writer.into_bytes(), [0x02, 0x01, 2, 0, 0, 0, b'a', b'b']);
    }

    #[test]
    fn rejects_malformed_input() {
        assert!(Reader::new(&[1]).u32().is_err());
        assert!(Reader::new(&[2]).bool().is_err());
        assert!(Reader::new(&[5, 0, 0, 0, b'a']).string().is_err());
        assert!(Reader::new(&[1, 0, 0, 0, 0xFF]).string().is_err());
        // A huge count must fail before allocating.
        assert!(
            Reader::new(&[0xFF, 0xFF, 0xFF, 0xFF])
                .list(|r| r.u8())
                .is_err()
        );
        assert!(Reader::new(&[0]).finish().is_err());
    }
}
