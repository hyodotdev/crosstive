//! Event delivery from a Rust module to its JavaScript listeners.

use std::fmt;
use std::sync::Arc;

/// Sends event values to JavaScript. Cheap to clone and safe to call from any
/// thread; values sent after the last listener leaves are dropped.
pub struct Emitter<T> {
    send: Arc<dyn Fn(T) + Send + Sync>,
}

impl<T> Emitter<T> {
    /// Wraps the function that delivers one value.
    pub fn new(send: impl Fn(T) + Send + Sync + 'static) -> Self {
        Self {
            send: Arc::new(send),
        }
    }

    /// Delivers `value` to every listener.
    pub fn emit(&self, value: T) {
        (self.send)(value);
    }
}

impl<T> Clone for Emitter<T> {
    fn clone(&self) -> Self {
        Self {
            send: Arc::clone(&self.send),
        }
    }
}

impl<T> fmt::Debug for Emitter<T> {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("Emitter")
    }
}

/// Keeps an event source running. The runtime drops it when the last
/// listener unsubscribes, which runs the stop function.
pub struct Subscription {
    stop: Option<Box<dyn FnOnce() + Send>>,
}

impl Subscription {
    /// Runs `stop` when the last listener leaves.
    pub fn new(stop: impl FnOnce() + Send + 'static) -> Self {
        Self {
            stop: Some(Box::new(stop)),
        }
    }

    /// For a source with nothing to stop.
    pub fn none() -> Self {
        Self { stop: None }
    }
}

impl Drop for Subscription {
    fn drop(&mut self) {
        if let Some(stop) = self.stop.take() {
            stop();
        }
    }
}

impl fmt::Debug for Subscription {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("Subscription")
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Mutex;
    use std::sync::atomic::{AtomicBool, Ordering};

    #[test]
    fn emitter_delivers_and_clones() {
        let seen = Arc::new(Mutex::new(Vec::new()));
        let sink = Arc::clone(&seen);
        let emitter = Emitter::new(move |value: u32| sink.lock().unwrap().push(value));
        emitter.clone().emit(1);
        emitter.emit(2);
        assert_eq!(*seen.lock().unwrap(), [1, 2]);
    }

    #[test]
    fn subscription_stops_once_on_drop() {
        let stopped = Arc::new(AtomicBool::new(false));
        let flag = Arc::clone(&stopped);
        let subscription = Subscription::new(move || flag.store(true, Ordering::SeqCst));
        assert!(!stopped.load(Ordering::SeqCst));
        drop(subscription);
        assert!(stopped.load(Ordering::SeqCst));
        drop(Subscription::none());
    }
}
