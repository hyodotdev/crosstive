//! Calls the fixture through its exported C ABI, the way the JSI glue does.

use std::ffi::c_void;
use std::ptr::null_mut;
use std::sync::mpsc::{Sender, channel};
use std::time::Duration;

use crosstive::__private::wire::{Reader, Writer};
use crosstive_fixture_echo as _;

type Done = unsafe extern "C" fn(*mut c_void, i32, *mut u8, usize);
type Emit = unsafe extern "C" fn(*mut c_void, *mut u8, usize);

unsafe extern "C" {
    fn cts_echo_init(data: *const u8, data_len: usize, cache: *const u8, cache_len: usize);
    fn cts_echo_free(data: *mut u8, size: usize);
    fn cts_echo_ping(error: *mut *mut u8, error_len: *mut usize) -> i32;
    fn cts_echo_add(a: f64, b: f64, out: *mut f64, e: *mut *mut u8, e_len: *mut usize) -> i32;
    fn cts_echo_echo_string(
        value: *const u8,
        value_len: usize,
        out: *mut *mut u8,
        out_len: *mut usize,
        error: *mut *mut u8,
        error_len: *mut usize,
    ) -> i32;
    fn cts_echo_xor_bytes(
        value: *const u8,
        value_len: usize,
        key: u8,
        out: *mut *mut u8,
        out_len: *mut usize,
        error: *mut *mut u8,
        error_len: *mut usize,
    ) -> i32;
    fn cts_echo_echo_option(
        value: *const u8,
        value_len: usize,
        out: *mut *mut u8,
        out_len: *mut usize,
        error: *mut *mut u8,
        error_len: *mut usize,
    ) -> i32;
    fn cts_echo_fail(code: i32, out: *mut i32, e: *mut *mut u8, e_len: *mut usize) -> i32;
    fn cts_echo_data_dir(
        out: *mut *mut u8,
        out_len: *mut usize,
        error: *mut *mut u8,
        error_len: *mut usize,
    ) -> i32;
    fn cts_echo_delayed_add(a: f64, b: f64, delay_ms: u32, context: *mut c_void, done: Done);
    fn cts_echo_fail_later(code: i32, context: *mut c_void, done: Done);
    fn cts_echo_tick_subscribe(
        context: *mut c_void,
        emit: Emit,
        error: *mut *mut u8,
        error_len: *mut usize,
    ) -> i32;
    fn cts_echo_tick_unsubscribe(context: *mut c_void);
}

fn init() {
    unsafe { cts_echo_init(b"/data".as_ptr(), 5, b"/cache".as_ptr(), 6) };
}

/// Copies and frees bytes the module handed out.
unsafe fn take(data: *mut u8, size: usize) -> Vec<u8> {
    let bytes = if size == 0 {
        Vec::new()
    } else {
        unsafe { std::slice::from_raw_parts(data, size) }.to_vec()
    };
    unsafe { cts_echo_free(data, size) };
    bytes
}

/// Calls a member that returns owned bytes.
fn bytes_out(
    call: impl FnOnce(*mut *mut u8, *mut usize, *mut *mut u8, *mut usize) -> i32,
) -> (i32, Vec<u8>, Vec<u8>) {
    let (mut out, mut out_len, mut error, mut error_len) = (null_mut(), 0, null_mut(), 0);
    let status = call(&mut out, &mut out_len, &mut error, &mut error_len);
    unsafe { (status, take(out, out_len), take(error, error_len)) }
}

#[test]
fn sync_members_pass_scalars_strings_bytes_and_wire_values() {
    init();
    let (mut error, mut error_len) = (null_mut(), 0);
    assert_eq!(unsafe { cts_echo_ping(&mut error, &mut error_len) }, 0);

    let mut sum = 0.0;
    let status = unsafe { cts_echo_add(1.5, 2.25, &mut sum, &mut error, &mut error_len) };
    assert_eq!((status, sum), (0, 3.75));

    let text = "héllo, 세계 👋";
    let (status, out, _) = bytes_out(|out, out_len, error, error_len| unsafe {
        cts_echo_echo_string(text.as_ptr(), text.len(), out, out_len, error, error_len)
    });
    assert_eq!((status, out.as_slice()), (0, text.as_bytes()));

    let (status, out, _) = bytes_out(|out, out_len, error, error_len| unsafe {
        cts_echo_echo_string(null_mut(), 0, out, out_len, error, error_len)
    });
    assert_eq!((status, out.len()), (0, 0));

    let (status, out, _) = bytes_out(|out, out_len, error, error_len| unsafe {
        cts_echo_xor_bytes([1, 2, 3].as_ptr(), 3, 0xff, out, out_len, error, error_len)
    });
    assert_eq!((status, out), (0, vec![0xfe, 0xfd, 0xfc]));

    let mut writer = Writer::new();
    writer.option(&Some("set".to_owned()), |w, item| w.string(item));
    let input = writer.into_bytes();
    let (status, out, _) = bytes_out(|out, out_len, error, error_len| unsafe {
        cts_echo_echo_option(input.as_ptr(), input.len(), out, out_len, error, error_len)
    });
    assert_eq!((status, &out), (0, &input));

    let (status, out, _) = bytes_out(|out, out_len, error, error_len| unsafe {
        cts_echo_data_dir(out, out_len, error, error_len)
    });
    assert_eq!((status, out.as_slice()), (0, b"/data".as_slice()));
}

#[test]
fn malformed_wire_data_is_an_internal_error() {
    init();
    let truncated = [1, 9, 0, 0, 0];
    let (status, _, error) = bytes_out(|out, out_len, error, error_len| unsafe {
        cts_echo_echo_option(truncated.as_ptr(), 5, out, out_len, error, error_len)
    });
    assert_eq!(status, 2);
    assert_eq!(
        String::from_utf8(error).unwrap(),
        "malformed wire data: buffer ended early"
    );
}

fn fail(code: i32) -> (i32, i32, Vec<u8>) {
    let (mut out, mut error, mut error_len) = (-1, null_mut(), 0);
    let status = unsafe { cts_echo_fail(code, &mut out, &mut error, &mut error_len) };
    (status, out, unsafe { take(error, error_len) })
}

#[test]
fn errors_and_panics_become_statuses() {
    init();
    assert_eq!(fail(0), (0, 0, Vec::new()));

    // `NotReady` is variant 1 and carries no fields.
    assert_eq!(fail(1), (1, -1, vec![1, 0, 0, 0]));

    let (status, _, error) = fail(2);
    assert_eq!(status, 1);
    let mut reader = Reader::new(&error);
    assert_eq!(reader.u32().unwrap(), 0);
    assert_eq!(reader.string().unwrap(), "the fixture rejects code 2");
    assert_eq!(reader.i32().unwrap(), 2);
    reader.finish().unwrap();

    let (status, _, error) = fail(7);
    assert_eq!(status, 2);
    assert_eq!(
        String::from_utf8(error).unwrap(),
        "the module panicked: the fixture has no behavior for code 7"
    );
}

unsafe extern "C" fn done(context: *mut c_void, status: i32, data: *mut u8, size: usize) {
    let sender = unsafe { Box::from_raw(context.cast::<Sender<(i32, Vec<u8>)>>()) };
    sender.send((status, unsafe { take(data, size) })).unwrap();
}

fn wait(start: impl FnOnce(*mut c_void)) -> (i32, Vec<u8>) {
    let (sender, receiver) = channel::<(i32, Vec<u8>)>();
    start(Box::into_raw(Box::new(sender)).cast());
    receiver.recv_timeout(Duration::from_secs(5)).unwrap()
}

#[test]
fn async_members_complete_once_with_a_wire_value_or_an_error() {
    init();
    let (status, payload) =
        wait(|context| unsafe { cts_echo_delayed_add(2.0, 3.0, 5, context, done) });
    assert_eq!((status, payload), (0, 5.0f64.to_le_bytes().to_vec()));

    let (status, payload) = wait(|context| unsafe { cts_echo_fail_later(1, context, done) });
    assert_eq!((status, payload), (1, vec![1, 0, 0, 0]));

    let (status, _) = wait(|context| unsafe { cts_echo_fail_later(9, context, done) });
    assert_eq!(status, 2);
}

unsafe extern "C" fn emit(context: *mut c_void, data: *mut u8, size: usize) {
    let sender = unsafe { &*context.cast::<Sender<Vec<u8>>>() };
    // The receiver may be gone: a value can arrive while unsubscribe runs.
    let _ = sender.send(unsafe { take(data, size) });
}

#[test]
fn events_emit_until_unsubscribed() {
    init();
    let (sender, receiver) = channel::<Vec<u8>>();
    let context = Box::into_raw(Box::new(sender));
    let (mut error, mut error_len) = (null_mut(), 0);
    let status =
        unsafe { cts_echo_tick_subscribe(context.cast(), emit, &mut error, &mut error_len) };
    assert_eq!(status, 0);

    for expected in 1..=3u32 {
        let payload = receiver.recv_timeout(Duration::from_secs(5)).unwrap();
        let mut reader = Reader::new(&payload);
        assert_eq!(reader.u32().unwrap(), expected);
        assert_eq!(reader.string().unwrap(), expected.to_string());
    }

    unsafe { cts_echo_tick_unsubscribe(context.cast()) };
    // The source checks its flag once per interval; let it stop before the
    // context it emits to is freed.
    std::thread::sleep(Duration::from_millis(100));
    while receiver.try_recv().is_ok() {}
    std::thread::sleep(Duration::from_millis(100));
    assert!(receiver.try_recv().is_err(), "no value after unsubscribe");
    drop(unsafe { Box::from_raw(context) });
}
