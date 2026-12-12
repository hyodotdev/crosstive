// JNI helpers for Android: the host adapter and the generated glue of
// modules implemented in Kotlin use them to call the Kotlin runtime.
//
// Strings cross as UTF-8 byte arrays, so every non-scalar value is a
// `byte[]` on the Java side.
#pragma once

#include <cstdint>
#include <cstdlib>
#include <stdexcept>
#include <string>

#include <fbjni/fbjni.h>
#include <jni.h>

namespace crosstive::jni {

using CompleteFn = void (*)(void *context, int32_t status, uint8_t *data, size_t size);
using EmitFn = void (*)(void *context, uint8_t *data, size_t size);

inline JNIEnv *env() {
  return facebook::jni::Environment::ensureCurrentThreadIsAttached();
}

// Frees the local references one native call creates.
class Frame final {
 public:
  explicit Frame(JNIEnv *env) : env_(env) { env_->PushLocalFrame(32); }
  Frame(const Frame &) = delete;
  Frame &operator=(const Frame &) = delete;
  ~Frame() { env_->PopLocalFrame(nullptr); }

 private:
  JNIEnv *env_;
};

// Finds an app class from any thread. Returns a local reference.
inline jclass findClass(JNIEnv *, const char *name) {
  return facebook::jni::findClassLocal(name).release();
}

inline jbyteArray toBytes(JNIEnv *env, const uint8_t *data, size_t size) {
  jbyteArray array = env->NewByteArray(static_cast<jsize>(size));
  if (array == nullptr) {
    env->ExceptionClear();
    throw std::runtime_error("crosstive: out of memory copying bytes to Java");
  }
  env->SetByteArrayRegion(array, 0, static_cast<jsize>(size), reinterpret_cast<const jbyte *>(data));
  return array;
}

inline std::string toString(JNIEnv *env, jbyteArray utf8) {
  std::string text(utf8 == nullptr ? 0 : static_cast<size_t>(env->GetArrayLength(utf8)), '\0');
  if (!text.empty()) {
    env->GetByteArrayRegion(utf8, 0, static_cast<jsize>(text.size()), reinterpret_cast<jbyte *>(text.data()));
  }
  return text;
}

// Copies a `byte[]` into memory the caller frees with `free`.
inline void give(JNIEnv *env, jbyteArray bytes, uint8_t **out, size_t *outSize) {
  jsize size = bytes == nullptr ? 0 : env->GetArrayLength(bytes);
  auto *copy = static_cast<uint8_t *>(std::malloc(size > 0 ? static_cast<size_t>(size) : 1));
  if (size > 0) {
    env->GetByteArrayRegion(bytes, 0, size, reinterpret_cast<jbyte *>(copy));
  }
  *out = copy;
  *outSize = static_cast<size_t>(size);
}

namespace detail {

inline void complete(JNIEnv *env, jclass, jlong context, jlong done, jint status, jbyteArray payload) {
  uint8_t *data = nullptr;
  size_t size = 0;
  give(env, payload, &data, &size);
  reinterpret_cast<CompleteFn>(done)(reinterpret_cast<void *>(context), status, data, size);
}

inline void emit(JNIEnv *env, jclass, jlong context, jlong emit, jbyteArray payload) {
  uint8_t *data = nullptr;
  size_t size = 0;
  give(env, payload, &data, &size);
  reinterpret_cast<EmitFn>(emit)(reinterpret_cast<void *>(context), data, size);
}

} // namespace detail

// Classes and members of the Kotlin runtime, looked up once per process.
struct Runtime {
  jclass moduleFailure;
  jfieldID moduleFailurePayload;
  jclass native;
  jmethodID describe;
};

inline const Runtime &runtime(JNIEnv *env) {
  static const Runtime instance = [env] {
    Frame frame(env);
    jclass failure = findClass(env, "io/github/hyodotdev/crosstive/ModuleFailure");
    jclass native = findClass(env, "io/github/hyodotdev/crosstive/Native");
    // Registered by pointer, so the callbacks need no exported symbol names.
    const JNINativeMethod methods[] = {
        {"complete", "(JJI[B)V", reinterpret_cast<void *>(&detail::complete)},
        {"emit", "(JJ[B)V", reinterpret_cast<void *>(&detail::emit)},
    };
    env->RegisterNatives(native, methods, 2);
    return Runtime{
        static_cast<jclass>(env->NewGlobalRef(failure)),
        env->GetFieldID(failure, "payload", "[B"),
        static_cast<jclass>(env->NewGlobalRef(native)),
        env->GetStaticMethodID(native, "describe", "(Ljava/lang/Throwable;)[B"),
    };
  }();
  return instance;
}

// Turns a pending Kotlin exception into a status and its payload: 1 with the
// wire-encoded module error, or 2 with a UTF-8 message. Returns 0 if nothing
// is pending.
inline int32_t failure(JNIEnv *env, uint8_t **error, size_t *errorSize) {
  if (!env->ExceptionCheck()) {
    return 0;
  }
  jthrowable thrown = env->ExceptionOccurred();
  env->ExceptionClear();
  const Runtime &classes = runtime(env);
  if (env->IsInstanceOf(thrown, classes.moduleFailure)) {
    give(env, static_cast<jbyteArray>(env->GetObjectField(thrown, classes.moduleFailurePayload)), error, errorSize);
    return 1;
  }
  auto message = static_cast<jbyteArray>(env->CallStaticObjectMethod(classes.native, classes.describe, thrown));
  give(env, message, error, errorSize);
  return 2;
}

// Throws a pending Kotlin exception as a C++ exception.
inline void throwPending(JNIEnv *env) {
  uint8_t *message = nullptr;
  size_t size = 0;
  if (failure(env, &message, &size) != 0) {
    std::string text(reinterpret_cast<char *>(message), size);
    std::free(message);
    throw std::runtime_error(text);
  }
}

} // namespace crosstive::jni
