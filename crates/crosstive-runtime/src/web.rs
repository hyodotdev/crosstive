//! The web host's side of the C ABI.
//!
//! WebAssembly cannot receive a JavaScript function as a function pointer, so
//! the host's callbacks are imports from the `crosstive` module, and each
//! module exports pointers to the trampolines below. The host must not run app
//! code inside an import: it copies the data, frees it, and settles later.

use std::ffi::c_void;

use crate::abi::{Done, Emit};

#[link(wasm_import_module = "crosstive")]
unsafe extern "C" {
    #[link_name = "done"]
    fn host_done(context: *mut c_void, status: i32, data: *mut u8, size: usize);
    #[link_name = "emit"]
    fn host_emit(context: *mut c_void, data: *mut u8, size: usize);
}

unsafe extern "C" fn done(context: *mut c_void, status: i32, data: *mut u8, size: usize) {
    unsafe { host_done(context, status, data, size) }
}

unsafe extern "C" fn emit(context: *mut c_void, data: *mut u8, size: usize) {
    unsafe { host_emit(context, data, size) }
}

/// The `done` argument the web host passes to an async member.
pub const DONE: Done = done;
/// The `emit` argument the web host passes to an event's subscribe.
pub const EMIT: Emit = emit;

/// Memory for one argument, which the host fills and returns through the
/// module's `free`.
pub fn alloc(size: usize) -> *mut u8 {
    if size == 0 {
        return std::ptr::null_mut();
    }
    Box::into_raw(vec![0u8; size].into_boxed_slice()).cast()
}
