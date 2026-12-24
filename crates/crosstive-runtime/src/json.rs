//! [`Json`]: a value whose shape a spec does not fix.

use std::collections::HashMap;

use crate::wire::{Reader, Result, WireError, Writer};

/// A JSON value, the spec type `crosstive::Json`.
///
/// Numbers are `f64`, as in JavaScript: an integer beyond 2^53 loses
/// precision, and JavaScript receives a NaN or an infinity as `null`. An
/// object does not keep the order of its keys.
#[derive(Debug, Clone, PartialEq, Default)]
pub enum Json {
    #[default]
    Null,
    Bool(bool),
    Number(f64),
    String(String),
    Array(Vec<Json>),
    Object(HashMap<String, Json>),
}

impl Json {
    /// Arrays and objects nest at most this deep on the way in or out.
    pub const MAX_DEPTH: usize = 128;
}

impl From<bool> for Json {
    fn from(value: bool) -> Self {
        Self::Bool(value)
    }
}

impl From<f64> for Json {
    fn from(value: f64) -> Self {
        Self::Number(value)
    }
}

impl From<&str> for Json {
    fn from(value: &str) -> Self {
        Self::String(value.to_owned())
    }
}

impl From<String> for Json {
    fn from(value: String) -> Self {
        Self::String(value)
    }
}

impl From<Vec<Json>> for Json {
    fn from(value: Vec<Json>) -> Self {
        Self::Array(value)
    }
}

impl From<HashMap<String, Json>> for Json {
    fn from(value: HashMap<String, Json>) -> Self {
        Self::Object(value)
    }
}

// One tag byte, then the value: see the layout table in `wire.rs`.
const NULL: u8 = 0;
const FALSE: u8 = 1;
const TRUE: u8 = 2;
const NUMBER: u8 = 3;
const STRING: u8 = 4;
const ARRAY: u8 = 5;
const OBJECT: u8 = 6;

impl Writer {
    pub fn json(&mut self, value: &Json) {
        match value {
            Json::Null => self.u8(NULL),
            Json::Bool(false) => self.u8(FALSE),
            Json::Bool(true) => self.u8(TRUE),
            Json::Number(number) => {
                self.u8(NUMBER);
                self.f64(*number);
            }
            Json::String(text) => {
                self.u8(STRING);
                self.string(text);
            }
            Json::Array(items) => {
                self.u8(ARRAY);
                self.list(items, Self::json);
            }
            Json::Object(entries) => {
                self.u8(OBJECT);
                self.map(entries, Self::json);
            }
        }
    }
}

impl Reader<'_> {
    pub fn json(&mut self) -> Result<Json> {
        self.json_within(Json::MAX_DEPTH)
    }

    /// `depth` is how many more arrays or objects may open.
    fn json_within(&mut self, depth: usize) -> Result<Json> {
        let nested = || {
            depth
                .checked_sub(1)
                .ok_or(WireError("JSON is nested too deep"))
        };
        Ok(match self.u8()? {
            NULL => Json::Null,
            FALSE => Json::Bool(false),
            TRUE => Json::Bool(true),
            NUMBER => Json::Number(self.f64()?),
            STRING => Json::String(self.string()?),
            ARRAY => {
                let depth = nested()?;
                Json::Array(self.list(|r| r.json_within(depth))?)
            }
            OBJECT => {
                let depth = nested()?;
                Json::Object(self.map(|r| r.json_within(depth))?)
            }
            _ => return Err(WireError("unknown JSON tag")),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn round_trip(value: &Json) -> Json {
        let mut writer = Writer::new();
        writer.json(value);
        let bytes = writer.into_bytes();
        let mut reader = Reader::new(&bytes);
        let read = reader.json().unwrap();
        reader.finish().unwrap();
        read
    }

    #[test]
    fn round_trips_every_shape() {
        let value = Json::Object(HashMap::from([
            ("null".to_owned(), Json::Null),
            ("yes".to_owned(), true.into()),
            ("no".to_owned(), false.into()),
            ("한글 🙂".to_owned(), "값".into()),
            ("".to_owned(), 1e300.into()),
            (
                "list".to_owned(),
                vec![Json::Array(Vec::new()), Json::Object(HashMap::new())].into(),
            ),
        ]));
        assert_eq!(round_trip(&value), value);
    }

    #[test]
    fn keeps_the_sign_of_zero() {
        let Json::Number(zero) = round_trip(&Json::Number(-0.0)) else {
            panic!("a number");
        };
        assert!(zero.is_sign_negative());
    }

    #[test]
    fn layout_is_a_tag_then_the_value() {
        let mut writer = Writer::new();
        writer.json(&vec![Json::Null, true.into(), "a".into()].into());
        assert_eq!(
            writer.into_bytes(),
            [5, 3, 0, 0, 0, 0, 2, 4, 1, 0, 0, 0, b'a']
        );
    }

    fn nested(depth: usize) -> Vec<u8> {
        let mut bytes = Vec::new();
        for _ in 0..depth {
            bytes.extend([ARRAY, 1, 0, 0, 0]);
        }
        bytes.push(NULL);
        bytes
    }

    #[test]
    fn rejects_malformed_input() {
        assert!(Reader::new(&[7]).json().is_err());
        assert!(Reader::new(&[NUMBER, 0]).json().is_err());
        assert!(Reader::new(&nested(Json::MAX_DEPTH)).json().is_ok());
        assert_eq!(
            Reader::new(&nested(Json::MAX_DEPTH + 1)).json(),
            Err(WireError("JSON is nested too deep"))
        );
        // A hostile depth fails before it can exhaust the stack.
        assert!(Reader::new(&nested(1_000_000)).json().is_err());
    }
}
