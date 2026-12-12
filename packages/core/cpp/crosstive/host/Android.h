// Host adapter for Android. The Kotlin runtime knows the app's directories.
#pragma once

#include <string>

#include "../Jni.h"

namespace crosstive::host {

namespace detail {

inline std::string callRuntime(const char *method) {
  JNIEnv *env = jni::env();
  jni::Frame frame(env);
  jclass runtime = jni::findClass(env, "io/github/hyodotdev/crosstive/Crosstive");
  jmethodID id = env->GetStaticMethodID(runtime, method, "()[B");
  auto path = static_cast<jbyteArray>(env->CallStaticObjectMethod(runtime, id));
  jni::throwPending(env);
  return jni::toString(env, path);
}

} // namespace detail

inline std::string dataDir() { return detail::callRuntime("dataDirUtf8"); }

inline std::string cacheDir() { return detail::callRuntime("cacheDirUtf8"); }

} // namespace crosstive::host
