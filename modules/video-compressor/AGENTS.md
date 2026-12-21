# VideoCompressor Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to VideoCompressor.

- **One rule decides what is encoded**, the same in `target` of both
  implementations: the size fits `maxSize` with even sides, the bit rate is
  the one asked for or 0.1 bit × pixels × 30, and never more than the file's
  size in bits divided by its length. A file that needs no smaller size and
  already has no more bits is returned as it is.
- **iOS reads and writes samples itself** (`AVAssetReader`, `AVAssetWriter`),
  because an export session takes no bit rate. One loop feeds every track and
  sleeps while the writer is full, so a writer that fails cannot leave a
  callback waiting. From iOS 26 it moves samples through the reader's
  providers and the writer's receivers (`appendImmediately`); before, through
  the outputs and inputs. Everything else is shared. Pictures stay as stored and the track's transform is
  copied, which keeps the rotation.
- **Android uses Media3 `Transformer`** on the main thread, where it is
  created, polled for progress, and cancelled. Setting a bit rate on the
  encoder factory is what makes it encode a video whose size does not change;
  without one it would copy the samples.
- **HDR becomes standard colors** on both: H.264 as written here holds none.
- **Sound** is encoded as AAC on iOS in every case, and copied on Android when
  it already is AAC.
- **`cancel` and a reload** set a flag (iOS) or cancel the coroutine
  (Android); the partial file is deleted before `compress` fails.
- **Verify:** the device checks in
  [`apps/example`](../../apps/example/README.md). Cases need `video`, the
  `file://` URI of a video as the value `video`, and one needs
  `video-compression`: the host starts `compress` on a video a few seconds
  long when the case begins.
