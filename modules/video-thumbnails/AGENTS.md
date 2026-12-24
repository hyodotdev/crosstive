# VideoThumbnails Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to VideoThumbnails.

- **Native code takes a key frame.** iOS and Apple TV leave the tolerances of
  `AVAssetImageGenerator` open and Android asks for `OPTION_CLOSEST_SYNC`, so
  no frame between key frames is decoded. The web seeks to the time itself.
- **iOS uses `generateCGImagesAsynchronously`**, because the async
  `image(at:)` needs iOS 16 and the module builds for 15.1.
- **Android decodes at the smaller size** with `getScaledFrameAtTime` from
  Android 8.1, and scales the full frame below it.
- **The web sets `crossOrigin = "anonymous"`**, so a video of a site without
  CORS fails to load instead of leaving a canvas that cannot be read.
- **Verify:** the device checks in
  [`apps/example`](../../apps/example/README.md). The case that makes a
  picture needs `video`: the host gives the URI of a video as the value
  `video`.
