//! Generator fixture: the Rust implementation of the Echo module.

use std::collections::HashMap;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread;
use std::time::Duration;

use crosstive::{Context, Create, Emitter, Json, Subscription};

pub use crosstive_fixture_echo_spec as spec;
use spec::{Color, Document, Echo, EchoError, Profile, Shape, Tick};

crosstive::glue!();

/// How often `tick` emits.
const TICK_INTERVAL: Duration = Duration::from_millis(20);

pub struct Implementation {
    data_dir: String,
}

impl Create for Implementation {
    fn create(context: &Context) -> Result<Self, String> {
        Ok(Self {
            data_dir: context.data_dir().to_string_lossy().into_owned(),
        })
    }
}

impl Echo for Implementation {
    fn ping(&self) {}

    fn add(&self, a: f64, b: f64) -> f64 {
        a + b
    }

    fn echo_bool(&self, value: bool) -> bool {
        value
    }

    fn echo_i8(&self, value: i8) -> i8 {
        value
    }

    fn echo_i16(&self, value: i16) -> i16 {
        value
    }

    fn echo_i32(&self, value: i32) -> i32 {
        value
    }

    fn echo_i64(&self, value: i64) -> i64 {
        value
    }

    fn echo_u8(&self, value: u8) -> u8 {
        value
    }

    fn echo_u16(&self, value: u16) -> u16 {
        value
    }

    fn echo_u32(&self, value: u32) -> u32 {
        value
    }

    fn echo_u64(&self, value: u64) -> u64 {
        value
    }

    fn echo_f32(&self, value: f32) -> f32 {
        value
    }

    fn echo_string(&self, value: String) -> String {
        value
    }

    fn xor_bytes(&self, mut value: Vec<u8>, key: u8) -> Vec<u8> {
        for byte in &mut value {
            *byte ^= key;
        }
        value
    }

    fn echo_option(&self, value: Option<String>) -> Option<String> {
        value
    }

    fn echo_list(&self, value: Vec<i32>) -> Vec<i32> {
        value
    }

    fn echo_map(&self, value: HashMap<String, f64>) -> HashMap<String, f64> {
        value
    }

    fn echo_profile(&self, value: Profile) -> Profile {
        value
    }

    fn echo_shape(&self, value: Shape) -> Shape {
        value
    }

    fn echo_color(&self, value: Color) -> Color {
        value
    }

    fn echo_json(&self, value: Json) -> Json {
        value
    }

    fn echo_optional_json(&self, value: Option<Json>) -> Option<Json> {
        value
    }

    fn echo_document(&self, value: Document) -> Document {
        value
    }

    fn sample_json(&self) -> Json {
        Json::Object(HashMap::from([
            ("nan".to_owned(), f64::NAN.into()),
            (
                "list".to_owned(),
                vec![1.0.into(), "two".into(), Json::Null].into(),
            ),
        ]))
    }

    fn fail(&self, code: i32) -> Result<i32, EchoError> {
        match code {
            0 => Ok(0),
            1 => Err(EchoError::NotReady),
            2 => Err(EchoError::Rejected {
                reason: "the fixture rejects code 2".into(),
                requested: code,
            }),
            other => panic!("the fixture has no behavior for code {other}"),
        }
    }

    async fn delayed_add(&self, a: f64, b: f64, delay_ms: u32) -> f64 {
        thread::sleep(Duration::from_millis(delay_ms.into()));
        a + b
    }

    async fn delayed_profile(&self, value: Profile) -> Profile {
        value
    }

    async fn fail_later(&self, code: i32) -> Result<i32, EchoError> {
        self.fail(code)
    }

    fn data_dir(&self) -> String {
        self.data_dir.clone()
    }

    fn tick(&self, emitter: Emitter<Tick>) -> Subscription {
        let running = Arc::new(AtomicBool::new(true));
        let flag = Arc::clone(&running);
        thread::spawn(move || {
            let mut count = 0;
            while flag.load(Ordering::SeqCst) {
                count += 1;
                emitter.emit(Tick {
                    count,
                    label: count.to_string(),
                    detail: Json::Object(HashMap::from([
                        ("count".to_owned(), f64::from(count).into()),
                        ("odd".to_owned(), (count % 2 == 1).into()),
                    ])),
                });
                thread::sleep(TICK_INTERVAL);
            }
        });
        Subscription::new(move || running.store(false, Ordering::SeqCst))
    }
}
