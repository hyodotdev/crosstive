// Host adapter for Apple platforms.
#pragma once

#include <string>

#include <CoreFoundation/CoreFoundation.h>
#include <sys/stat.h>

namespace crosstive::host {

namespace detail {

// The app container's home directory, without a trailing slash.
inline std::string homeDir() {
  CFURLRef url = CFCopyHomeDirectoryURL();
  char path[PATH_MAX] = {0};
  CFURLGetFileSystemRepresentation(url, true, reinterpret_cast<UInt8 *>(path), sizeof(path));
  CFRelease(url);
  return path;
}

inline std::string ensureDir(const std::string &parent, const char *name) {
  std::string path = parent + "/" + name;
  mkdir(path.c_str(), 0755);
  return path;
}

} // namespace detail

inline std::string dataDir() {
#if CROSSTIVE_PLATFORM_TVOS
  // tvOS gives apps no persistent storage; Caches is the one place they may write.
  auto caches = detail::ensureDir(detail::homeDir() + "/Library", "Caches");
  return detail::ensureDir(detail::ensureDir(caches, "Application Support"), "crosstive");
#else
  return detail::ensureDir(detail::ensureDir(detail::homeDir() + "/Library", "Application Support"), "crosstive");
#endif
}

inline std::string cacheDir() {
  return detail::ensureDir(detail::ensureDir(detail::homeDir() + "/Library", "Caches"), "crosstive");
}

} // namespace crosstive::host
