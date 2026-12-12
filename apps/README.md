# Apps

Apps built on Crosstive that are not part of any single package.

- `example/`: sample apps built on every official module, opened from one
  menu, and the checks that keep the modules working: the conformance suites
  and the two generator fixtures on a device, a simulator, and the web. It is
  the output of `crosstive create` and `crosstive build`, so a hand-edited
  native file in it is a CLI defect.

Checks of one runtime on its own stay with that runtime, such as
`packages/core/ios/Tests`, not here.
