// What a Rust module needs from the host app: where it may keep files.
// Each platform implements these two functions in `host/<Platform>.h`.
#pragma once

#include <string>

#include "Platform.h"

namespace crosstive::host {

// Directory for files that must survive app restarts. Created if missing.
std::string dataDir();

// Directory the system may clear at any time. Created if missing.
std::string cacheDir();

} // namespace crosstive::host

#if CROSSTIVE_PLATFORM_ANDROID
#include "host/Android.h"
#elif CROSSTIVE_PLATFORM_IOS || CROSSTIVE_PLATFORM_TVOS
#include "host/Apple.h"
#else
#error "crosstive: no host adapter for this platform. Add one under crosstive/host/."
#endif
