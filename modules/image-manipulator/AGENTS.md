# ImageManipulator Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to ImageManipulator.

- **The picture is decoded at about the target size**, so a large photo does not
  fill the memory.
- **The web draws on a canvas**, which turns the picture upright and drops its
  metadata as the native code does.
