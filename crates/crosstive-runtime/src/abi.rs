//! The C boundary of a Rust module. Generated glue is a thin layer of
//! `extern "C"` functions over these helpers.
//!
//! Every function a module exports follows one contract:
//!
//! - Pointer arguments are valid only for the duration of the call.
//! - Bytes handed to the caller are owned by the caller, who returns them
//!   through the module's `free` function.
//! - A call returns a status: [`OK`], [`MODULE_ERROR`] with the member's
//!   wire-encoded error, or [`INTERNAL_ERROR`] with a UTF-8 message.
//! - A panic never crosses the boundary; it becomes [`INTERNAL_ERROR`].

use std::any::Any;
use std::ffi::c_void;
use std::future::Future;
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::pin::pin;
#[cfg(not(target_family = "wasm"))]
use std::sync::Arc;
#[cfg(not(target_family = "wasm"))]
use std::sync::mpsc::{Receiver, Sender, channel};
use std::sync::{Mutex, OnceLock, PoisonError};
#[cfg(not(target_family = "wasm"))]
use std::task::Wake;
use std::task::{Context as TaskContext, Poll, Waker};
#[cfg(not(target_family = "wasm"))]
use std::thread::{self, Thread};

use crate::wire::{self, Reader, WireError, Writer};
use crate::{Context, Create, Subscription};

pub const OK: i32 = 0;
pub const MODULE_ERROR: i32 = 1;
pub const INTERNAL_ERROR: i32 = 2;

/// Why a call did not produce a value.
#[derive(Debug)]
pub enum Failure {
    /// The member's own error, wire-encoded.
    Module(Vec<u8>),
    /// A failure the spec does not describe.
    Internal(String),
}

impl Failure {
    fn into_parts(self) -> (i32, Vec<u8>) {
        match self {
            Failure::Module(payload) => (MODULE_ERROR, payload),
            Failure::Internal(message) => (INTERNAL_ERROR, message.into_bytes()),
        }
    }
}

impl From<WireError> for Failure {
    fn from(error: WireError) -> Self {
        Failure::Internal(error.to_string())
    }
}

/// Called once with the result of an async member.
pub type Done = unsafe extern "C" fn(*mut c_void, i32, *mut u8, usize);
/// Called with each value of an event.
pub type Emit = unsafe extern "C" fn(*mut c_void, *mut u8, usize);

fn into_raw(bytes: Vec<u8>) -> (*mut u8, usize) {
    if bytes.is_empty() {
        return (std::ptr::null_mut(), 0);
    }
    let boxed = bytes.into_boxed_slice();
    let len = boxed.len();
    (Box::into_raw(boxed).cast(), len)
}

/// Hands `bytes` to the caller.
///
/// # Safety
/// `out` and `out_len` must be valid for writes.
pub unsafe fn give(bytes: Vec<u8>, out: *mut *mut u8, out_len: *mut usize) {
    let (ptr, len) = into_raw(bytes);
    unsafe {
        out.write(ptr);
        out_len.write(len);
    }
}

/// Takes back bytes handed out by [`give`], [`Done`], or [`Emit`].
///
/// # Safety
/// `ptr` and `len` must come from this module and not be freed twice.
pub unsafe fn free(ptr: *mut u8, len: usize) {
    if !ptr.is_null() {
        drop(unsafe { Box::from_raw(std::ptr::slice_from_raw_parts_mut(ptr, len)) });
    }
}

/// Borrows an argument.
///
/// # Safety
/// `ptr` must be valid for `len` bytes for the lifetime `'a`.
pub unsafe fn slice<'a>(ptr: *const u8, len: usize) -> &'a [u8] {
    if len == 0 {
        &[]
    } else {
        unsafe { std::slice::from_raw_parts(ptr, len) }
    }
}

/// Copies a UTF-8 argument.
///
/// # Safety
/// See [`slice`].
pub unsafe fn string(ptr: *const u8, len: usize) -> Result<String, Failure> {
    String::from_utf8(unsafe { slice(ptr, len) }.to_vec())
        .map_err(|_| Failure::Internal("a string argument is not UTF-8".into()))
}

/// Copies a bytes argument.
///
/// # Safety
/// See [`slice`].
pub unsafe fn bytes(ptr: *const u8, len: usize) -> Vec<u8> {
    unsafe { slice(ptr, len) }.to_vec()
}

/// Reads a wire-encoded argument.
///
/// # Safety
/// See [`slice`].
pub unsafe fn decode<T>(
    ptr: *const u8,
    len: usize,
    read: impl FnOnce(&mut Reader<'_>) -> wire::Result<T>,
) -> Result<T, Failure> {
    let mut reader = Reader::new(unsafe { slice(ptr, len) });
    let value = read(&mut reader)?;
    reader.finish()?;
    Ok(value)
}

/// Wire-encodes a value.
pub fn encode(write: impl FnOnce(&mut Writer)) -> Vec<u8> {
    let mut writer = Writer::new();
    write(&mut writer);
    writer.into_bytes()
}

/// Builds the context from the directories the host passes to `init`.
///
/// # Safety
/// See [`slice`].
pub unsafe fn context(
    data_dir: *const u8,
    data_dir_len: usize,
    cache_dir: *const u8,
    cache_dir_len: usize,
) -> Context {
    let path = |ptr, len| String::from_utf8_lossy(unsafe { slice(ptr, len) }).into_owned();
    Context::new(path(data_dir, data_dir_len), path(cache_dir, cache_dir_len))
}

/// Holds a module's single instance, created on first use.
pub struct Slot<T> {
    context: OnceLock<Context>,
    instance: OnceLock<Result<T, String>>,
}

impl<T: Create> Slot<T> {
    pub const fn new() -> Self {
        Self {
            context: OnceLock::new(),
            instance: OnceLock::new(),
        }
    }

    /// Records the host context. Later calls keep the first one.
    pub fn init(&self, context: Context) {
        let _ = self.context.set(context);
    }

    pub fn get(&self) -> Result<&T, Failure> {
        let context = self
            .context
            .get()
            .ok_or_else(|| Failure::Internal("the module was used before `init`".into()))?;
        self.instance
            .get_or_init(|| T::create(context))
            .as_ref()
            .map_err(|message| Failure::Internal(message.clone()))
    }
}

impl<T: Create> Default for Slot<T> {
    fn default() -> Self {
        Self::new()
    }
}

fn panic_message(panic: Box<dyn Any + Send>) -> String {
    let text = panic
        .downcast_ref::<&str>()
        .copied()
        .or_else(|| panic.downcast_ref::<String>().map(String::as_str))
        .unwrap_or("unknown panic");
    format!("the module panicked: {text}")
}

fn guarded<T>(body: impl FnOnce() -> Result<T, Failure>) -> Result<T, Failure> {
    catch_unwind(AssertUnwindSafe(body))
        .unwrap_or_else(|panic| Err(Failure::Internal(panic_message(panic))))
}

/// Runs a sync member and returns its status. `body` writes the result.
///
/// # Safety
/// `error` and `error_len` must be valid for writes.
pub unsafe fn sync(
    error: *mut *mut u8,
    error_len: *mut usize,
    body: impl FnOnce() -> Result<(), Failure>,
) -> i32 {
    match guarded(body) {
        Ok(()) => OK,
        Err(failure) => {
            let (status, payload) = failure.into_parts();
            unsafe { give(payload, error, error_len) };
            status
        }
    }
}

struct Completion {
    context: *mut c_void,
    done: Done,
}

// SAFETY: the host's completion may be called from any thread.
unsafe impl Send for Completion {}

impl Completion {
    fn finish(self, result: Result<Vec<u8>, Failure>) {
        let (status, payload) = match result {
            Ok(payload) => (OK, payload),
            Err(failure) => failure.into_parts(),
        };
        let (ptr, len) = into_raw(payload);
        // SAFETY: the host passed `done` with `context` for exactly this call.
        unsafe { (self.done)(self.context, status, ptr, len) };
    }
}

/// Runs an async member on the module thread pool and calls `done` once.
///
/// `args` are decoded by the caller, on the calling thread, because argument
/// pointers do not outlive the call. The future is created and polled on one
/// worker thread, so it does not need to be `Send`.
///
/// # Safety
/// `done` must accept `context` from any thread.
pub unsafe fn spawn<A, F>(
    context: *mut c_void,
    done: Done,
    args: Result<A, Failure>,
    body: impl FnOnce(A) -> F + Send + 'static,
) where
    A: Send + 'static,
    F: Future<Output = Result<Vec<u8>, Failure>>,
{
    let completion = Completion { context, done };
    match args {
        Err(failure) => completion.finish(Err(failure)),
        #[cfg(not(target_family = "wasm"))]
        Ok(args) => run(Box::new(move || {
            completion.finish(guarded(|| block_on(body(args))));
        })),
        #[cfg(target_family = "wasm")]
        Ok(args) => completion.finish(guarded(|| poll_once(body(args)))),
    }
}

/// Polls an async member once on the calling thread. The web has no thread
/// to wait on and no wake source yet, so a future that is not ready fails.
#[cfg(target_family = "wasm")]
fn poll_once<F>(future: F) -> Result<Vec<u8>, Failure>
where
    F: Future<Output = Result<Vec<u8>, Failure>>,
{
    match pin!(future).poll(&mut TaskContext::from_waker(Waker::noop())) {
        Poll::Ready(result) => result,
        Poll::Pending => Err(Failure::Internal(
            "the member waited, which an async member cannot do on the web".into(),
        )),
    }
}

#[cfg(not(target_family = "wasm"))]
type Job = Box<dyn FnOnce() + Send>;

/// Queues a job on the pool, starting the workers on first use.
#[cfg(not(target_family = "wasm"))]
fn run(job: Job) {
    static QUEUE: OnceLock<Sender<Job>> = OnceLock::new();
    let queue = QUEUE.get_or_init(|| {
        let (sender, receiver) = channel::<Job>();
        let receiver = Arc::new(Mutex::new(receiver));
        let workers = thread::available_parallelism().map_or(2, |n| n.get().clamp(2, 8));
        for index in 0..workers {
            let receiver = Arc::clone(&receiver);
            thread::Builder::new()
                .name(format!("crosstive-{index}"))
                .spawn(move || work(&receiver))
                .expect("the system can start a thread");
        }
        sender
    });
    queue.send(job).expect("workers outlive the queue");
}

#[cfg(not(target_family = "wasm"))]
fn work(receiver: &Mutex<Receiver<Job>>) {
    loop {
        let job = receiver
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .recv();
        match job {
            Ok(job) => job(),
            Err(_) => return,
        }
    }
}

/// Polls a future to completion on the current thread.
#[cfg(not(target_family = "wasm"))]
fn block_on<F: Future>(future: F) -> F::Output {
    struct Unpark(Thread);

    impl Wake for Unpark {
        fn wake(self: Arc<Self>) {
            self.0.unpark();
        }
    }

    let waker = Waker::from(Arc::new(Unpark(thread::current())));
    let mut context = TaskContext::from_waker(&waker);
    let mut future = pin!(future);
    loop {
        match future.as_mut().poll(&mut context) {
            Poll::Ready(value) => return value,
            Poll::Pending => thread::park(),
        }
    }
}

/// Delivers event payloads to the host.
#[derive(Clone, Copy)]
pub struct Sink {
    context: *mut c_void,
    emit: Emit,
}

// SAFETY: the host's emit function may be called from any thread.
unsafe impl Send for Sink {}
unsafe impl Sync for Sink {}

impl Sink {
    /// # Safety
    /// `emit` must accept `context` from any thread until the matching
    /// unsubscribe returns, and ignore it afterwards.
    pub unsafe fn new(context: *mut c_void, emit: Emit) -> Self {
        Self { context, emit }
    }

    pub fn send(&self, payload: Vec<u8>) {
        let (ptr, len) = into_raw(payload);
        // SAFETY: guaranteed by `Sink::new`.
        unsafe { (self.emit)(self.context, ptr, len) };
    }
}

/// The running sources of one event, keyed by the host's context.
pub struct Events {
    live: Mutex<Vec<(usize, Subscription)>>,
}

impl Events {
    pub const fn new() -> Self {
        Self {
            live: Mutex::new(Vec::new()),
        }
    }

    /// Starts a source for `context` and returns the status.
    ///
    /// # Safety
    /// `error` and `error_len` must be valid for writes.
    pub unsafe fn subscribe(
        &self,
        context: *mut c_void,
        error: *mut *mut u8,
        error_len: *mut usize,
        start: impl FnOnce() -> Result<Subscription, Failure>,
    ) -> i32 {
        unsafe {
            sync(error, error_len, || {
                let subscription = start()?;
                self.lock().push((context as usize, subscription));
                Ok(())
            })
        }
    }

    /// Stops the source started for `context`.
    pub fn unsubscribe(&self, context: *mut c_void) {
        let stopped: Vec<_> = {
            let mut live = self.lock();
            let (stopped, kept) = std::mem::take(&mut *live)
                .into_iter()
                .partition(|(key, _)| *key == context as usize);
            *live = kept;
            stopped
        };
        // Dropping a subscription runs module code; keep a panic inside.
        let _ = catch_unwind(AssertUnwindSafe(|| drop(stopped)));
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, Vec<(usize, Subscription)>> {
        self.live.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

impl Default for Events {
    fn default() -> Self {
        Self::new()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU32, Ordering};
    use std::sync::mpsc;

    struct Counter;

    impl Create for Counter {
        fn create(_: &Context) -> Result<Self, String> {
            Ok(Counter)
        }
    }

    struct Broken;

    impl Create for Broken {
        fn create(_: &Context) -> Result<Self, String> {
            Err("no disk".into())
        }
    }

    unsafe fn take(ptr: *mut u8, len: usize) -> Vec<u8> {
        let bytes = unsafe { slice(ptr, len) }.to_vec();
        unsafe { free(ptr, len) };
        bytes
    }

    #[test]
    fn slot_needs_init_and_reports_a_failed_create() {
        let slot = Slot::<Counter>::new();
        assert!(matches!(slot.get(), Err(Failure::Internal(_))));
        slot.init(Context::new("/data", "/cache"));
        assert!(slot.get().is_ok());

        let broken = Slot::<Broken>::new();
        broken.init(Context::new("/data", "/cache"));
        let Err(Failure::Internal(message)) = broken.get() else {
            panic!("expected a failure");
        };
        assert_eq!(message, "no disk");
    }

    #[test]
    fn sync_reports_errors_and_panics() {
        let mut error = std::ptr::null_mut();
        let mut error_len = 0;
        unsafe {
            assert_eq!(sync(&mut error, &mut error_len, || Ok(())), OK);
            let status = sync(&mut error, &mut error_len, || {
                Err(Failure::Module(vec![7, 8]))
            });
            assert_eq!(status, MODULE_ERROR);
            assert_eq!(take(error, error_len), [7, 8]);
            let status = sync(&mut error, &mut error_len, || panic!("boom"));
            assert_eq!(status, INTERNAL_ERROR);
            assert_eq!(take(error, error_len), b"the module panicked: boom");
        }
    }

    #[test]
    fn empty_buffers_are_null() {
        let mut out = std::ptr::dangling_mut();
        let mut out_len = 9;
        unsafe {
            give(Vec::new(), &mut out, &mut out_len);
            assert!(out.is_null());
            assert_eq!(out_len, 0);
            free(out, out_len);
            assert_eq!(string(out, 0).unwrap(), "");
        }
    }

    unsafe extern "C" fn report(context: *mut c_void, status: i32, ptr: *mut u8, len: usize) {
        let sender = unsafe { Box::from_raw(context.cast::<mpsc::Sender<(i32, Vec<u8>)>>()) };
        sender.send((status, unsafe { take(ptr, len) })).unwrap();
    }

    fn spawn_and_wait<F>(
        args: Result<u8, Failure>,
        body: impl FnOnce(u8) -> F + Send + 'static,
    ) -> (i32, Vec<u8>)
    where
        F: Future<Output = Result<Vec<u8>, Failure>>,
    {
        let (sender, receiver) = mpsc::channel();
        let context = Box::into_raw(Box::new(sender)).cast();
        unsafe { spawn(context, report, args, body) };
        receiver.recv().unwrap()
    }

    #[test]
    fn pool_runs_every_job_queued_from_several_threads() {
        let (sender, receiver) = mpsc::channel();
        let callers: Vec<_> = (0..4)
            .map(|caller| {
                let sender = sender.clone();
                thread::spawn(move || {
                    for job in 0..50 {
                        let sender = sender.clone();
                        run(Box::new(move || sender.send(caller * 50 + job).unwrap()));
                    }
                })
            })
            .collect();
        for caller in callers {
            caller.join().unwrap();
        }
        let mut done: Vec<u32> = (0..200).map(|_| receiver.recv().unwrap()).collect();
        done.sort_unstable();
        assert_eq!(done, (0..200).collect::<Vec<_>>());
    }

    #[test]
    fn spawn_completes_once_for_every_outcome() {
        let ok = spawn_and_wait(Ok(2), |n| async move { Ok(vec![n, n]) });
        assert_eq!(ok, (OK, vec![2, 2]));
        let failed = spawn_and_wait(Ok(0), |_| async { Err(Failure::Module(vec![1])) });
        assert_eq!(failed, (MODULE_ERROR, vec![1]));
        let bad_args = spawn_and_wait(Err(Failure::Internal("bad".into())), |_| async {
            Ok(Vec::new())
        });
        assert_eq!(bad_args, (INTERNAL_ERROR, b"bad".to_vec()));
        let panicked = spawn_and_wait(Ok(0), |_| async { panic!("late") });
        assert_eq!(panicked.0, INTERNAL_ERROR);
    }

    #[test]
    fn events_run_per_context_and_stop_on_unsubscribe() {
        static STOPPED: AtomicU32 = AtomicU32::new(0);
        let events = Events::new();
        let mut error = std::ptr::null_mut();
        let mut error_len = 0;
        let start = || {
            Ok(Subscription::new(|| {
                STOPPED.fetch_add(1, Ordering::SeqCst);
            }))
        };
        unsafe {
            let first = std::ptr::without_provenance_mut::<c_void>(1);
            let second = std::ptr::without_provenance_mut::<c_void>(2);
            assert_eq!(
                events.subscribe(first, &mut error, &mut error_len, start),
                OK
            );
            assert_eq!(
                events.subscribe(second, &mut error, &mut error_len, start),
                OK
            );
            events.unsubscribe(first);
            assert_eq!(STOPPED.load(Ordering::SeqCst), 1);
            events.unsubscribe(first);
            events.unsubscribe(second);
            assert_eq!(STOPPED.load(Ordering::SeqCst), 2);

            let status = events.subscribe(first, &mut error, &mut error_len, || {
                Err(Failure::Internal("not ready".into()))
            });
            assert_eq!(status, INTERNAL_ERROR);
            assert_eq!(take(error, error_len), b"not ready");
        }
    }
}
