// C++ runtime shared by every generated module on every platform.
//
// Generated glue converts JSI values with the codecs here and calls the
// module's C ABI. Nothing in this file names a platform: iOS, Android, and
// any later target compile the same code.
//
// Header-only on purpose: each module compiles its own copy, so modules do
// not link against each other or against a shared runtime library.
#pragma once

#include <algorithm>
#include <atomic>
#include <bit>
#include <cmath>
#include <cstdint>
#include <cstdlib>
#include <cstring>
#include <limits>
#include <memory>
#include <mutex>
#include <optional>
#include <stdexcept>
#include <string>
#include <unordered_map>
#include <utility>
#include <vector>

#include <ReactCommon/CallInvoker.h>
#include <ReactCommon/TurboModule.h>
#include <jsi/jsi.h>
#include <react/bridging/Function.h>

#include "Platform.h"

namespace crosstive {

using namespace facebook;

static_assert(std::endian::native == std::endian::little, "the wire format is little-endian");

// Status a module C function returns.
constexpr int32_t kOk = 0;
// The payload is the member's error, wire-encoded.
constexpr int32_t kModuleError = 1;
// The payload is a UTF-8 message: a panic, an uncaught exception, or a module that failed to start.
constexpr int32_t kInternalError = 2;

using FreeFn = void (*)(uint8_t *, size_t);

// Bytes the native side allocated. Freed with the module's free function.
class Owned final {
 public:
  explicit Owned(FreeFn free) : free_(free) {}
  Owned(uint8_t *ptr, size_t len, FreeFn free) : ptr_(ptr), len_(len), free_(free) {}
  Owned(Owned &&other) noexcept : ptr_(other.ptr_), len_(other.len_), free_(other.free_) { other.ptr_ = nullptr; }
  Owned(const Owned &) = delete;
  Owned &operator=(const Owned &) = delete;
  Owned &operator=(Owned &&) = delete;
  ~Owned() {
    if (ptr_ != nullptr) {
      free_(ptr_, len_);
    }
  }

  uint8_t **ptr() { return &ptr_; }
  size_t *len() { return &len_; }
  uint8_t *data() const { return ptr_; }
  size_t size() const { return len_; }

 private:
  uint8_t *ptr_ = nullptr;
  size_t len_ = 0;
  FreeFn free_;
};

// Native bytes handed to JavaScript as an ArrayBuffer without a copy.
class OwnedArrayBuffer final : public jsi::MutableBuffer {
 public:
  explicit OwnedArrayBuffer(Owned bytes) : bytes_(std::move(bytes)) {}
  size_t size() const override { return bytes_.size(); }
  uint8_t *data() override { return bytes_.data(); }

 private:
  Owned bytes_;
};

// Bytes copied out of a wire buffer for an ArrayBuffer.
class CopiedArrayBuffer final : public jsi::MutableBuffer {
 public:
  CopiedArrayBuffer(const uint8_t *data, size_t size) : bytes_(data, data + size) {}
  size_t size() const override { return bytes_.size(); }
  uint8_t *data() override { return bytes_.data(); }

 private:
  std::vector<uint8_t> bytes_;
};

// Appends values in the wire format. See crates/crosstive-runtime/src/wire.rs.
class Writer final {
 public:
  template <class T>
  void put(T value) {
    auto *bytes = reinterpret_cast<const uint8_t *>(&value);
    buf_.insert(buf_.end(), bytes, bytes + sizeof(T));
  }

  void count(size_t value) {
    if (value > std::numeric_limits<uint32_t>::max()) {
      throw std::length_error("crosstive: a value is larger than 4 GiB");
    }
    put(static_cast<uint32_t>(value));
  }

  void bytes(const uint8_t *data, size_t size) {
    count(size);
    buf_.insert(buf_.end(), data, data + size);
  }

  // Fills in a count whose place `put<uint32_t>(0)` kept at offset `at`.
  void setCount(size_t at, size_t value) {
    if (value > std::numeric_limits<uint32_t>::max()) {
      throw std::length_error("crosstive: a value is larger than 4 GiB");
    }
    auto count = static_cast<uint32_t>(value);
    std::memcpy(buf_.data() + at, &count, sizeof(count));
  }

  const uint8_t *data() const { return buf_.data(); }
  size_t size() const { return buf_.size(); }

 private:
  std::vector<uint8_t> buf_;
};

// Both sides are generated from one spec, so this means a build mixed two
// versions of a module.
[[noreturn]] inline void malformed() {
  throw std::runtime_error("crosstive: malformed wire data");
}

// Reads values in the order they were written.
class Reader final {
 public:
  Reader(const uint8_t *data, size_t size) : at_(data), left_(size) {}
  explicit Reader(const Owned &bytes) : Reader(bytes.data(), bytes.size()) {}

  template <class T>
  T take() {
    T value;
    std::memcpy(&value, advance(sizeof(T)), sizeof(T));
    return value;
  }

  // A count is checked against the bytes left before anything is allocated.
  size_t count() {
    size_t value = take<uint32_t>();
    if (value > left_) {
      malformed();
    }
    return value;
  }

  std::pair<const uint8_t *, size_t> bytes() {
    size_t size = take<uint32_t>();
    return {advance(size), size};
  }

 private:
  const uint8_t *advance(size_t size) {
    if (size > left_) {
      malformed();
    }
    const uint8_t *start = at_;
    at_ += size;
    left_ -= size;
    return start;
  }

  const uint8_t *at_;
  size_t left_;
};

// Throws a JavaScript TypeError: `Expected a string for `key`.`
[[noreturn]] inline void typeError(jsi::Runtime &rt, const char *expected, const char *what) {
  std::string message = std::string("Expected ") + expected + " for `" + what + "`.";
  auto error = rt.global().getPropertyAsFunction(rt, "TypeError").callAsConstructor(rt, message);
  throw jsi::JSError(rt, std::move(error));
}

inline void requireArgs(jsi::Runtime &rt, size_t count, size_t expected, const char *member) {
  if (count < expected) {
    std::string message =
        std::string(member) + " takes " + std::to_string(expected) + " arguments, got " + std::to_string(count) + ".";
    auto error = rt.global().getPropertyAsFunction(rt, "TypeError").callAsConstructor(rt, message);
    throw jsi::JSError(rt, std::move(error));
  }
}

// An optional argument at the end of a call, which JavaScript may leave out.
inline jsi::Value optionalArg(jsi::Runtime &rt, const jsi::Value *args, size_t count, size_t index) {
  return index < count ? jsi::Value(rt, args[index]) : jsi::Value::undefined();
}

// The same for a record with only optional fields: left out, it is `{}`.
inline jsi::Value optionsArg(jsi::Runtime &rt, const jsi::Value *args, size_t count, size_t index) {
  auto value = optionalArg(rt, args, count, index);
  return value.isUndefined() ? jsi::Value(rt, jsi::Object(rt)) : std::move(value);
}

// Codecs. Each converts one spec type between JSI and either a C argument
// (`fromJs` / `toJs`) or the wire format (`write` / `read`).

struct Unit {
  static jsi::Value read(jsi::Runtime &, Reader &) { return jsi::Value::undefined(); }
};

struct Bool {
  static bool fromJs(jsi::Runtime &rt, const jsi::Value &value, const char *what) {
    if (!value.isBool()) {
      typeError(rt, "a boolean", what);
    }
    return value.getBool();
  }
  static jsi::Value toJs(jsi::Runtime &, bool value) { return jsi::Value(value); }
  static void write(jsi::Runtime &rt, const jsi::Value &value, Writer &w, const char *what) {
    w.put<uint8_t>(fromJs(rt, value, what) ? 1 : 0);
  }
  static jsi::Value read(jsi::Runtime &rt, Reader &r) { return toJs(rt, r.take<uint8_t>() != 0); }
};

// Integers up to 32 bits are JavaScript numbers; a fraction or an
// out-of-range value is a TypeError, not a silent truncation.
template <class T>
struct Int {
  static T fromJs(jsi::Runtime &rt, const jsi::Value &value, const char *what) {
    if (value.isNumber()) {
      double number = value.getNumber();
      if (number >= static_cast<double>(std::numeric_limits<T>::min()) &&
          number <= static_cast<double>(std::numeric_limits<T>::max()) && number == std::trunc(number)) {
        return static_cast<T>(number);
      }
    }
    std::string expected = "an integer from " + std::to_string(std::numeric_limits<T>::min()) + " to " +
        std::to_string(std::numeric_limits<T>::max());
    typeError(rt, expected.c_str(), what);
  }
  static jsi::Value toJs(jsi::Runtime &, T value) { return jsi::Value(static_cast<double>(value)); }
  static void write(jsi::Runtime &rt, const jsi::Value &value, Writer &w, const char *what) {
    w.put(fromJs(rt, value, what));
  }
  static jsi::Value read(jsi::Runtime &rt, Reader &r) { return toJs(rt, r.take<T>()); }
};

using I8 = Int<int8_t>;
using I16 = Int<int16_t>;
using I32 = Int<int32_t>;
using U8 = Int<uint8_t>;
using U16 = Int<uint16_t>;
using U32 = Int<uint32_t>;

// 64-bit integers are JavaScript bigints, so no value loses precision.
struct I64 {
  static int64_t fromJs(jsi::Runtime &rt, const jsi::Value &value, const char *what) {
    if (value.isBigInt()) {
      auto big = value.getBigInt(rt);
      if (big.isInt64(rt)) {
        return big.getInt64(rt);
      }
    }
    typeError(rt, "a bigint that fits in 64 signed bits", what);
  }
  static jsi::Value toJs(jsi::Runtime &rt, int64_t value) { return jsi::BigInt::fromInt64(rt, value); }
  static void write(jsi::Runtime &rt, const jsi::Value &value, Writer &w, const char *what) {
    w.put(fromJs(rt, value, what));
  }
  static jsi::Value read(jsi::Runtime &rt, Reader &r) { return toJs(rt, r.take<int64_t>()); }
};

struct U64 {
  static uint64_t fromJs(jsi::Runtime &rt, const jsi::Value &value, const char *what) {
    if (value.isBigInt()) {
      auto big = value.getBigInt(rt);
      if (big.isUint64(rt)) {
        return big.getUint64(rt);
      }
    }
    typeError(rt, "a bigint from 0 that fits in 64 bits", what);
  }
  static jsi::Value toJs(jsi::Runtime &rt, uint64_t value) { return jsi::BigInt::fromUint64(rt, value); }
  static void write(jsi::Runtime &rt, const jsi::Value &value, Writer &w, const char *what) {
    w.put(fromJs(rt, value, what));
  }
  static jsi::Value read(jsi::Runtime &rt, Reader &r) { return toJs(rt, r.take<uint64_t>()); }
};

template <class T>
struct Float {
  static T fromJs(jsi::Runtime &rt, const jsi::Value &value, const char *what) {
    if (!value.isNumber()) {
      typeError(rt, "a number", what);
    }
    return static_cast<T>(value.getNumber());
  }
  static jsi::Value toJs(jsi::Runtime &, T value) { return jsi::Value(static_cast<double>(value)); }
  static void write(jsi::Runtime &rt, const jsi::Value &value, Writer &w, const char *what) {
    w.put(fromJs(rt, value, what));
  }
  static jsi::Value read(jsi::Runtime &rt, Reader &r) { return toJs(rt, r.take<T>()); }
};

using F32 = Float<float>;
using F64 = Float<double>;

// A string's UTF-8 bytes as a C argument.
inline const uint8_t *utf8(const std::string &text) {
  return reinterpret_cast<const uint8_t *>(text.data());
}

struct Str {
  static std::string fromJs(jsi::Runtime &rt, const jsi::Value &value, const char *what) {
    if (!value.isString()) {
      typeError(rt, "a string", what);
    }
    return value.getString(rt).utf8(rt);
  }
  static jsi::Value toJs(jsi::Runtime &rt, const Owned &text) {
    return text.size() == 0 ? jsi::String::createFromAscii(rt, "")
                            : jsi::String::createFromUtf8(rt, text.data(), text.size());
  }
  static void write(jsi::Runtime &rt, const jsi::Value &value, Writer &w, const char *what) {
    std::string text = fromJs(rt, value, what);
    w.bytes(utf8(text), text.size());
  }
  static jsi::Value read(jsi::Runtime &rt, Reader &r) {
    auto [data, size] = r.bytes();
    return jsi::String::createFromUtf8(rt, data, size);
  }
};

// Bytes borrowed from a JavaScript ArrayBuffer or typed-array view for the
// length of one call.
struct BytesView {
  const uint8_t *data;
  size_t size;
};

struct Bytes {
  // Empty when `value` is neither an ArrayBuffer nor a typed-array view.
  static std::optional<BytesView> view(jsi::Runtime &rt, const jsi::Value &value) {
    if (value.isObject()) {
      auto object = value.getObject(rt);
      if (object.isArrayBuffer(rt)) {
        auto buffer = object.getArrayBuffer(rt);
        return BytesView{buffer.data(rt), buffer.size(rt)};
      }
      auto backing = object.getProperty(rt, "buffer");
      if (backing.isObject() && backing.getObject(rt).isArrayBuffer(rt)) {
        auto buffer = backing.getObject(rt).getArrayBuffer(rt);
        auto offset = static_cast<size_t>(object.getProperty(rt, "byteOffset").asNumber());
        auto length = static_cast<size_t>(object.getProperty(rt, "byteLength").asNumber());
        if (offset + length <= buffer.size(rt)) {
          return BytesView{buffer.data(rt) + offset, length};
        }
      }
    }
    return std::nullopt;
  }
  static BytesView fromJs(jsi::Runtime &rt, const jsi::Value &value, const char *what) {
    auto bytes = view(rt, value);
    if (!bytes) {
      typeError(rt, "an ArrayBuffer or a typed array", what);
    }
    return *bytes;
  }
  // Zero-copy: JavaScript owns the native allocation from here.
  static jsi::Value toJs(jsi::Runtime &rt, Owned bytes) {
    return jsi::ArrayBuffer(rt, std::make_shared<OwnedArrayBuffer>(std::move(bytes)));
  }
  static void write(jsi::Runtime &rt, const jsi::Value &value, Writer &w, const char *what) {
    auto view = fromJs(rt, value, what);
    w.bytes(view.data, view.size);
  }
  static jsi::Value read(jsi::Runtime &rt, Reader &r) {
    auto [data, size] = r.bytes();
    return jsi::ArrayBuffer(rt, std::make_shared<CopiedArrayBuffer>(data, size));
  }
};

// A bytes parameter: bytes as `Bytes` takes them, or a string's UTF-8 bytes.
struct BytesArgument {
  std::string text;
  BytesView view;

  BytesArgument(jsi::Runtime &rt, const jsi::Value &value, const char *what) : view{nullptr, 0} {
    if (value.isString()) {
      text = value.getString(rt).utf8(rt);
      view = {utf8(text), text.size()};
    } else if (auto bytes = Bytes::view(rt, value)) {
      view = *bytes;
    } else {
      typeError(rt, "an ArrayBuffer, a typed array, or a string", what);
    }
  }
  // `view` points into `text`, so a copy would dangle.
  BytesArgument(const BytesArgument &) = delete;
  BytesArgument &operator=(const BytesArgument &) = delete;
};

// `null` and `undefined` both mean "no value"; the native side returns `null`.
template <class T>
struct Opt {
  static void write(jsi::Runtime &rt, const jsi::Value &value, Writer &w, const char *what) {
    if (value.isNull() || value.isUndefined()) {
      w.put<uint8_t>(0);
    } else {
      w.put<uint8_t>(1);
      T::write(rt, value, w, what);
    }
  }
  static jsi::Value read(jsi::Runtime &rt, Reader &r) {
    return r.take<uint8_t>() != 0 ? T::read(rt, r) : jsi::Value::null();
  }
};

template <class T>
struct List {
  static void write(jsi::Runtime &rt, const jsi::Value &value, Writer &w, const char *what) {
    if (!value.isObject() || !value.getObject(rt).isArray(rt)) {
      typeError(rt, "an array", what);
    }
    auto array = value.getObject(rt).getArray(rt);
    size_t size = array.size(rt);
    w.count(size);
    for (size_t i = 0; i < size; i++) {
      T::write(rt, array.getValueAtIndex(rt, i), w, what);
    }
  }
  static jsi::Value read(jsi::Runtime &rt, Reader &r) {
    size_t size = r.count();
    jsi::Array array(rt, size);
    for (size_t i = 0; i < size; i++) {
      array.setValueAtIndex(rt, i, T::read(rt, r));
    }
    return array;
  }
};

// A plain object with string keys.
template <class T>
struct Map {
  static void write(jsi::Runtime &rt, const jsi::Value &value, Writer &w, const char *what) {
    if (!value.isObject()) {
      typeError(rt, "an object", what);
    }
    auto object = value.getObject(rt);
    auto names = object.getPropertyNames(rt);
    size_t size = names.size(rt);
    w.count(size);
    for (size_t i = 0; i < size; i++) {
      auto name = names.getValueAtIndex(rt, i).toString(rt);
      std::string key = name.utf8(rt);
      w.bytes(utf8(key), key.size());
      T::write(rt, object.getProperty(rt, jsi::PropNameID::forString(rt, name)), w, what);
    }
  }
  static jsi::Value read(jsi::Runtime &rt, Reader &r) {
    size_t size = r.count();
    jsi::Object object(rt);
    for (size_t i = 0; i < size; i++) {
      auto [key, keySize] = r.bytes();
      auto name = jsi::PropNameID::forUtf8(rt, key, keySize);
      object.setProperty(rt, name, T::read(rt, r));
    }
    return object;
  }
};

// `crosstive::Json`: null, a boolean, a finite number, a string, an array, or
// an object of them. What `JSON.stringify` drops is dropped: a property that
// holds `undefined` is left out, and `undefined` in an array becomes `null`.
struct Json {
  // Arrays and objects nest at most this deep, so neither a cycle nor a
  // hostile value can exhaust the stack here or in the implementation.
  static constexpr size_t kMaxDepth = 128;

  static void write(jsi::Runtime &rt, const jsi::Value &value, Writer &w, const char *what) {
    put(rt, value, w, what, kMaxDepth);
  }
  static jsi::Value read(jsi::Runtime &rt, Reader &r) { return take(rt, r, kMaxDepth); }

 private:
  enum Tag : uint8_t { kNull, kFalse, kTrue, kNumber, kString, kArray, kObject };

  static void put(jsi::Runtime &rt, const jsi::Value &value, Writer &w, const char *what, size_t depth) {
    if (value.isNull()) {
      w.put<uint8_t>(kNull);
    } else if (value.isBool()) {
      w.put<uint8_t>(value.getBool() ? kTrue : kFalse);
    } else if (value.isNumber()) {
      double number = value.getNumber();
      if (!std::isfinite(number)) {
        typeError(rt, "a JSON value whose numbers are finite", what);
      }
      w.put<uint8_t>(kNumber);
      w.put(number);
    } else if (value.isString()) {
      w.put<uint8_t>(kString);
      Str::write(rt, value, w, what);
    } else if (value.isObject()) {
      auto object = value.getObject(rt);
      if (object.isFunction(rt) || object.isArrayBuffer(rt) || object.isHostObject(rt)) {
        typeError(rt, "a JSON value", what);
      }
      if (depth == 0) {
        typeError(rt, "a JSON value nested at most 128 levels deep", what);
      }
      if (object.isArray(rt)) {
        auto array = object.getArray(rt);
        size_t size = array.size(rt);
        w.put<uint8_t>(kArray);
        w.count(size);
        for (size_t i = 0; i < size; i++) {
          auto item = array.getValueAtIndex(rt, i);
          if (item.isUndefined()) {
            w.put<uint8_t>(kNull);
          } else {
            put(rt, item, w, what, depth - 1);
          }
        }
        return;
      }
      auto names = object.getPropertyNames(rt);
      w.put<uint8_t>(kObject);
      size_t countAt = w.size();
      w.put<uint32_t>(0);
      size_t written = 0;
      for (size_t i = 0, size = names.size(rt); i < size; i++) {
        auto name = names.getValueAtIndex(rt, i).toString(rt);
        auto property = object.getProperty(rt, jsi::PropNameID::forString(rt, name));
        if (property.isUndefined()) {
          continue;
        }
        std::string key = name.utf8(rt);
        w.bytes(utf8(key), key.size());
        put(rt, property, w, what, depth - 1);
        written++;
      }
      w.setCount(countAt, written);
    } else {
      // `undefined`, a symbol, or a bigint.
      typeError(rt, "a JSON value", what);
    }
  }

  static jsi::Value take(jsi::Runtime &rt, Reader &r, size_t depth) {
    switch (r.take<uint8_t>()) {
      case kNull:
        return jsi::Value::null();
      case kFalse:
        return jsi::Value(false);
      case kTrue:
        return jsi::Value(true);
      case kNumber: {
        // JSON has no NaN or infinity; native code that sends one gets `null`.
        double number = r.take<double>();
        return std::isfinite(number) ? jsi::Value(number) : jsi::Value::null();
      }
      case kString:
        return Str::read(rt, r);
      case kArray: {
        if (depth == 0) {
          malformed();
        }
        size_t size = r.count();
        jsi::Array array(rt, size);
        for (size_t i = 0; i < size; i++) {
          array.setValueAtIndex(rt, i, take(rt, r, depth - 1));
        }
        return array;
      }
      case kObject: {
        if (depth == 0) {
          malformed();
        }
        size_t size = r.count();
        jsi::Object object(rt);
        for (size_t i = 0; i < size; i++) {
          auto [key, keySize] = r.bytes();
          auto item = take(rt, r, depth - 1);
          if (keySize == 9 && std::memcmp(key, "__proto__", 9) == 0) {
            defineProto(rt, object, std::move(item));
          } else {
            object.setProperty(rt, jsi::PropNameID::forUtf8(rt, key, keySize), std::move(item));
          }
        }
        return object;
      }
      default:
        malformed();
    }
  }

  // Assigning `__proto__` would replace the prototype; this makes it a key, as `JSON.parse` does.
  static void defineProto(jsi::Runtime &rt, const jsi::Object &object, jsi::Value value) {
    jsi::Object descriptor(rt);
    descriptor.setProperty(rt, "value", std::move(value));
    descriptor.setProperty(rt, "writable", true);
    descriptor.setProperty(rt, "enumerable", true);
    descriptor.setProperty(rt, "configurable", true);
    rt.global().getPropertyAsObject(rt, "Object").getPropertyAsFunction(rt, "defineProperty").call(
        rt, object, jsi::String::createFromAscii(rt, "__proto__"), descriptor);
  }
};

// A plain enum is a string in JavaScript and a variant index on the wire.
// `Names` provides `static constexpr const char *names[]` and `expected`.
template <class Names>
struct PlainEnum {
  static uint32_t index(jsi::Runtime &rt, const jsi::Value &value, const char *what) {
    if (value.isString()) {
      std::string name = value.getString(rt).utf8(rt);
      uint32_t i = 0;
      for (const char *candidate : Names::names) {
        if (name == candidate) {
          return i;
        }
        i++;
      }
    }
    typeError(rt, Names::expected, what);
  }
  static const char *name(uint32_t index) {
    if (index >= std::size(Names::names)) {
      malformed();
    }
    return Names::names[index];
  }
  static void write(jsi::Runtime &rt, const jsi::Value &value, Writer &w, const char *what) {
    w.put(index(rt, value, what));
  }
  static jsi::Value read(jsi::Runtime &rt, Reader &r) {
    return jsi::String::createFromAscii(rt, name(r.take<uint32_t>()));
  }
};

// Reads the object a record or a data-carrying enum is written from.
inline jsi::Object asObject(jsi::Runtime &rt, const jsi::Value &value, const char *what) {
  if (!value.isObject()) {
    typeError(rt, "an object", what);
  }
  return value.getObject(rt);
}

// Errors. JavaScript's `crosstive` package installs `__crosstiveError`, which
// builds an instance of the module's error class so `instanceof` works.

[[noreturn]] inline void throwError(
    jsi::Runtime &rt, const char *module, const char *errorName, const char *code, jsi::Object fields) {
  fields.setProperty(rt, "module", jsi::String::createFromAscii(rt, module));
  fields.setProperty(rt, "code", jsi::String::createFromAscii(rt, code));
  auto hook = rt.global().getProperty(rt, "__crosstiveError");
  if (hook.isObject() && hook.getObject(rt).isFunction(rt)) {
    auto error = hook.getObject(rt).getFunction(rt).call(
        rt, jsi::String::createFromAscii(rt, errorName), std::move(fields));
    throw jsi::JSError(rt, std::move(error));
  }
  auto message = fields.getProperty(rt, "message");
  std::string text = message.isString() ? message.getString(rt).utf8(rt) : std::string(module) + ": " + code;
  auto error = rt.global().getPropertyAsFunction(rt, "Error").callAsConstructor(rt, text).getObject(rt);
  auto names = fields.getPropertyNames(rt);
  for (size_t i = 0, size = names.size(rt); i < size; i++) {
    auto name = jsi::PropNameID::forString(rt, names.getValueAtIndex(rt, i).toString(rt));
    error.setProperty(rt, name, fields.getProperty(rt, name));
  }
  throw jsi::JSError(rt, jsi::Value(rt, error));
}

// A panic, an uncaught native exception, or a module that failed to start.
[[noreturn]] inline void throwInternal(jsi::Runtime &rt, const char *module, const uint8_t *message, size_t size) {
  jsi::Object fields(rt);
  fields.setProperty(rt, "message", jsi::String::createFromUtf8(rt, message, size));
  throwError(rt, module, "CrosstiveError", "internal", std::move(fields));
}

// What an async member returns on a platform that does not implement it.
inline jsi::Value rejectUnavailable(jsi::Runtime &rt, const char *module, const char *member) {
  try {
    jsi::Object fields(rt);
    std::string message = std::string(module) + "." + member + " is not available on this platform.";
    fields.setProperty(rt, "message", jsi::String::createFromUtf8(rt, message));
    throwError(rt, module, "CrosstiveError", "unavailable", std::move(fields));
  } catch (const jsi::JSError &error) {
    auto promise = rt.global().getPropertyAsObject(rt, "Promise");
    return promise.getPropertyAsFunction(rt, "reject").callWithThis(rt, promise, error.value());
  }
}

// For members that declare no error.
struct NoError {
  [[noreturn]] static void raise(jsi::Runtime &rt, const char *module, Reader &) {
    static const char message[] = "an error arrived from a member that declares none";
    throwInternal(rt, module, reinterpret_cast<const uint8_t *>(message), sizeof(message) - 1);
  }
};

// Throws the JavaScript error for a non-zero status. `Module` provides
// `name`; `Error` provides `raise(rt, module, reader)`.
template <class Module, class Error>
[[noreturn]] void fail(jsi::Runtime &rt, int32_t status, const Owned &payload) {
  if (status == kModuleError) {
    Reader reader(payload);
    Error::raise(rt, Module::name, reader);
  }
  throwInternal(rt, Module::name, payload.data(), payload.size());
}

// Promises. A pending call owns the two settle functions; React Native's
// AsyncCallback hops to the JavaScript thread and turns into a no-op once the
// runtime is gone.

struct PendingCall {
  react::AsyncCallback<> resolve;
  react::AsyncCallback<> reject;
};

// The completion a module C function calls exactly once, from any thread.
// `Module` provides `name` and `free`; `Result` and `Error` are codecs.
template <class Module, class Result, class Error>
void complete(void *context, int32_t status, uint8_t *data, size_t size) {
  std::unique_ptr<PendingCall> call(static_cast<PendingCall *>(context));
  auto payload = std::make_shared<Owned>(data, size, Module::free);
  if (status == kOk) {
    call->resolve.call([payload](jsi::Runtime &rt, jsi::Function &resolve) {
      Reader reader(*payload);
      resolve.call(rt, Result::read(rt, reader));
    });
    return;
  }
  call->reject.call([payload, status](jsi::Runtime &rt, jsi::Function &reject) {
    try {
      fail<Module, Error>(rt, status, *payload);
    } catch (const jsi::JSError &error) {
      reject.call(rt, error.value());
    }
  });
}

// Creates a Promise and hands `start` the context for the completion.
template <class Start>
jsi::Value promise(jsi::Runtime &rt, const std::shared_ptr<react::CallInvoker> &invoker, Start &&start) {
  auto executor = jsi::Function::createFromHostFunction(
      rt, jsi::PropNameID::forAscii(rt, "executor"), 2,
      [invoker, start = std::forward<Start>(start)](
          jsi::Runtime &rt, const jsi::Value &, const jsi::Value *args, size_t) -> jsi::Value {
        auto *call = new PendingCall{
            react::AsyncCallback<>(rt, args[0].getObject(rt).getFunction(rt), invoker),
            react::AsyncCallback<>(rt, args[1].getObject(rt).getFunction(rt), invoker)};
        start(static_cast<void *>(call));
        return jsi::Value::undefined();
      });
  return rt.global().getPropertyAsFunction(rt, "Promise").callAsConstructor(rt, executor);
}

// What an event returns on a platform that never emits it.
inline jsi::Value silentSubscription(jsi::Runtime &rt) {
  jsi::Object subscription(rt);
  subscription.setProperty(
      rt, "remove",
      jsi::Function::createFromHostFunction(
          rt, jsi::PropNameID::forAscii(rt, "remove"), 0,
          [](jsi::Runtime &, const jsi::Value &, const jsi::Value *, size_t) { return jsi::Value::undefined(); }));
  return subscription;
}

// Events. The native source runs while at least one listener is subscribed.
// It emits with a token, not a pointer, so an emit that races module teardown
// finds nothing and is dropped.

class EventHub final {
 public:
  using Listeners = std::vector<std::pair<uint64_t, react::AsyncCallback<>>>;

  struct Channel {
    std::mutex mutex;
    Listeners listeners;
    uint64_t nextListener = 1;

    bool has(uint64_t id) {
      std::lock_guard<std::mutex> lock(mutex);
      return std::any_of(listeners.begin(), listeners.end(), [id](const auto &entry) { return entry.first == id; });
    }
  };

  static EventHub &instance() {
    static EventHub hub;
    return hub;
  }

  uint64_t open(const std::shared_ptr<Channel> &channel) {
    std::lock_guard<std::mutex> lock(mutex_);
    uint64_t token = next_++;
    channels_[token] = channel;
    return token;
  }

  void close(uint64_t token) {
    std::lock_guard<std::mutex> lock(mutex_);
    channels_.erase(token);
  }

  std::shared_ptr<Channel> find(uint64_t token) {
    std::lock_guard<std::mutex> lock(mutex_);
    auto found = channels_.find(token);
    return found == channels_.end() ? nullptr : found->second.lock();
  }

 private:
  std::mutex mutex_;
  uint64_t next_ = 1;
  std::unordered_map<uint64_t, std::weak_ptr<Channel>> channels_;
};

// What a module C function calls for each event value, from any thread.
template <class Module, class Payload>
void emit(void *context, uint8_t *data, size_t size) {
  auto payload = std::make_shared<Owned>(data, size, Module::free);
  auto channel = EventHub::instance().find(reinterpret_cast<uintptr_t>(context));
  if (channel == nullptr) {
    return;
  }
  std::lock_guard<std::mutex> lock(channel->mutex);
  for (auto &[id, listener] : channel->listeners) {
    listener.call([payload, channel, id = id](jsi::Runtime &rt, jsi::Function &callback) {
      // The listener may have been removed while this waited for the thread.
      if (!channel->has(id)) {
        return;
      }
      Reader reader(*payload);
      callback.call(rt, Payload::read(rt, reader));
    });
  }
}

using EmitFn = void (*)(void *context, uint8_t *data, size_t size);
using SubscribeFn = int32_t (*)(void *context, EmitFn emit, uint8_t **error, size_t *errorSize);
using UnsubscribeFn = void (*)(void *context);

// One event of one module instance.
template <class Module, class Payload>
class Event final {
 public:
  Event(SubscribeFn subscribe, UnsubscribeFn unsubscribe)
      : state_(std::make_shared<State>(subscribe, unsubscribe)) {}

  // Adds a listener and returns `{remove()}`.
  jsi::Value add(
      jsi::Runtime &rt, const std::shared_ptr<react::CallInvoker> &invoker, const jsi::Value &listener) {
    if (!listener.isObject() || !listener.getObject(rt).isFunction(rt)) {
      typeError(rt, "a function", "listener");
    }
    uint64_t id = state_->add(react::AsyncCallback<>(rt, listener.getObject(rt).getFunction(rt), invoker));
    if (state_->token == 0) {
      Owned error(Module::free);
      int32_t status = state_->start(&emit<Module, Payload>, error);
      if (status != kOk) {
        state_->remove(id);
        fail<Module, NoError>(rt, status, error);
      }
    }
    jsi::Object subscription(rt);
    std::weak_ptr<State> weak = state_;
    subscription.setProperty(
        rt, "remove",
        jsi::Function::createFromHostFunction(
            rt, jsi::PropNameID::forAscii(rt, "remove"), 0,
            [weak, id](jsi::Runtime &, const jsi::Value &, const jsi::Value *, size_t) -> jsi::Value {
              if (auto state = weak.lock()) {
                state->remove(id);
              }
              return jsi::Value::undefined();
            }));
    return subscription;
  }

 private:
  // Listeners change on the JavaScript thread only; the channel's mutex
  // guards them against an emit on another thread.
  struct State {
    State(SubscribeFn subscribe, UnsubscribeFn unsubscribe)
        : subscribe(subscribe), unsubscribe(unsubscribe), channel(std::make_shared<EventHub::Channel>()) {}

    // Stops the native source when the module goes away with listeners left.
    ~State() { stop(); }

    uint64_t add(react::AsyncCallback<> listener) {
      std::lock_guard<std::mutex> lock(channel->mutex);
      uint64_t id = channel->nextListener++;
      channel->listeners.emplace_back(id, std::move(listener));
      return id;
    }

    int32_t start(EmitFn emit, Owned &error) {
      token = EventHub::instance().open(channel);
      int32_t status = subscribe(context(), emit, error.ptr(), error.len());
      if (status != kOk) {
        EventHub::instance().close(token);
        token = 0;
      }
      return status;
    }

    void remove(uint64_t id) {
      bool last;
      {
        std::lock_guard<std::mutex> lock(channel->mutex);
        std::erase_if(channel->listeners, [id](const auto &entry) { return entry.first == id; });
        last = channel->listeners.empty();
      }
      if (last) {
        stop();
      }
    }

    void stop() {
      if (token != 0) {
        EventHub::instance().close(token);
        unsubscribe(context());
        token = 0;
      }
    }

    void *context() const { return reinterpret_cast<void *>(static_cast<uintptr_t>(token)); }

    SubscribeFn subscribe;
    UnsubscribeFn unsubscribe;
    std::shared_ptr<EventHub::Channel> channel;
    uint64_t token = 0;
  };

  std::shared_ptr<State> state_;
};

// The time one JavaScript runtime uses a Swift or Kotlin module, whose one
// instance outlives it. `stopped` runs once for each: when the runtime goes
// away, or when a reload starts the next one before that.
template <void (*stopped)()>
class Session final {
 public:
  Session() : id_(next_++) {
    // A stop still running for the runtime before ends first.
    std::lock_guard<std::mutex> lock(mutex_);
    if (current_.exchange(id_) != 0) {
      stopped();
    }
  }
  Session(const Session &) = delete;
  Session &operator=(const Session &) = delete;
  ~Session() {
    std::lock_guard<std::mutex> lock(mutex_);
    if (uint64_t id = id_; current_.compare_exchange_strong(id, 0)) {
      stopped();
    }
  }

 private:
  inline static std::atomic<uint64_t> next_{1};
  inline static std::atomic<uint64_t> current_{0};
  inline static std::mutex mutex_;
  uint64_t id_;
};

// Base of every generated module.
class Module : public react::TurboModule {
 public:
  Module(std::string name, std::shared_ptr<react::CallInvoker> invoker)
      : react::TurboModule(std::move(name), std::move(invoker)) {}

  const std::shared_ptr<react::CallInvoker> &invoker() const { return jsInvoker_; }
};

} // namespace crosstive
