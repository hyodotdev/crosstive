// Which platform this build targets. Generated glue guards members that only
// some platforms implement with these macros; a new platform adds one here
// and a row in the generator's platform registry.
#pragma once

#if defined(__ANDROID__)
#define CROSSTIVE_PLATFORM_ANDROID 1
#else
#define CROSSTIVE_PLATFORM_ANDROID 0
#endif

#if defined(__APPLE__)
#include <TargetConditionals.h>
#endif

#if defined(__APPLE__) && TARGET_OS_IOS
#define CROSSTIVE_PLATFORM_IOS 1
#else
#define CROSSTIVE_PLATFORM_IOS 0
#endif

#if defined(__APPLE__) && TARGET_OS_TV
#define CROSSTIVE_PLATFORM_TVOS 1
#else
#define CROSSTIVE_PLATFORM_TVOS 0
#endif
