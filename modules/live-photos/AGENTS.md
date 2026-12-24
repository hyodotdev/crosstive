# LivePhotos Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to LivePhotos.

- **iOS pairs the two files by an ID inside them**, in the maker notes of the photo and the
  metadata of the video. A file that was converted or compressed loses it, and the view
  fails with `unreadable`.
- **Android and the web have no such view.** Theirs is the photo over a video, so any photo
  and video play there.
- **The Android player exists only while it plays**, so a list of photos holds no decoders.
- **The picker finds the video**: `modules/image-picker` copies the two parts of a Live Photo
  on iOS, and cuts the video out of a Motion Photo on Android and the web.
- **Verify:** open the sample, press the photo and let go early, press until it ends, then
  play it with the button. Choose one from the library on a simulator with `simctl addmedia`,
  which takes the photo and the video of one name together.
