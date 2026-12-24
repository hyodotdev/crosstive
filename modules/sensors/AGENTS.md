# Sensors Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to Sensors.

- **Axes:** `x` right, `y` to the top, `z` out of the screen, right-handed, and
  fixed to the device: they do not turn with the interface.
- **Acceleration** is gravity's pull in units of gravity: flat on a table reads
  `z = -1`. Core Motion reports exactly that. Android reports the opposite, the
  push of the table, in m/s²: at rest its `z` is `+9.81`, so
  `g = -value / 9.80665`. The W3C has Android's sign and unit, so Chrome and
  Firefox convert the same way; WebKit multiplies Core Motion's value by 9.81
  and keeps its sign, so there `g = value / 9.80665`. `navigator.vendor` tells
  WebKit apart.
- **Linear acceleration** is the same value without gravity, so a push reads
  opposite to its direction on every platform, and the conversions are the same.
- **Rotation** is right-handed on all three. Core Motion and Android report
  radians per second around `x`, `y`, `z`. The web reports degrees per second,
  named `alpha` (`x`), `beta` (`y`), `gamma` (`z`); this order differs from the
  one of `deviceorientation`.
- **Attitude** is the turn from the ground's axes (`Z` up) to the device's:
  `R = Rz(yaw) · Rx(pitch) · Ry(roll)`, Core Motion's convention. Multiplied out,
  its last row is `(-cos p · sin r, sin p, cos p · cos r)` and its second column
  `(-sin y · cos p, cos y · cos p, sin p)`, so
  `pitch = asin(R32)`, `roll = atan2(-R31, R33)`, `yaw = atan2(-R12, R22)`.
  Pitch is within ±π/2, roll and yaw within ±π. With the device upright
  (`|sin p| ≈ 1`) only `yaw ± roll` is defined, and it all goes to `yaw`.
  - Android fills `R` from the rotation vector's quaternion.
    `SensorManager.getOrientation` is not used: its angles have other signs and
    another order.
  - `deviceorientation` turns in the same order,
    `Rz(alpha) · Rx(beta) · Ry(gamma)`, but lets `beta` go to ±180° and `gamma`
    only to ±90°, so the web goes through `R` too.
  - The platform picks where `yaw = 0` is when the sensor starts. Android
    prefers `TYPE_GAME_ROTATION_VECTOR`, which leaves the compass out.
- **Bias:** iOS takes rotation and magnetic field from device motion, which
  removes the device's own bias as Android's calibrated sensors do. No field is
  reported before iOS has calibrated its compass.
- **One `CMMotionManager`**, as Apple asks for. Its device motion serves four
  events at the shortest of their intervals, and each event leaves out what is
  too early for its own. Stopping a source cancels its `OperationQueue`, so
  each source has a queue of its own.
- **A new interval on Android** registers a second listener before it removes
  the first: with none registered the sensor restarts and `yaw` jumps. The
  shortest interval, 10 ms, is 100 Hz, below the 200 Hz above which Android 12
  wants `HIGH_SAMPLING_RATE_SENSORS`.
- **Steps** count from the moment the event starts. Android's counter runs
  since the device started, so its first event is the baseline. Without
  permission the event waits: `requestPermission` wakes it, and so does an
  activity that comes back from the settings.
- **`permission` on the web:** Safari has no call that only reads, so the module
  keeps the last answer. Chrome has a setting that blocks every sensor, which
  `navigator.permissions` tells under `accelerometer`.
- **iOS asks for the barometer too:** `CMAltimeter` needs Motion & Fitness, as
  the step counter does. There is no call that only asks, so the module
  reads the sensor once.
- **`at` on iOS** reads `systemUptime`, one of Apple's required-reason APIs. The
  template's `PrivacyInfo.xcprivacy` declares it (`35F9.1`).
- **JavaScript reload** sets every interval back to 100 ms; the runtime ends the
  events.
- **Conversions** have no Android or iOS in them. `test/` checks the web's with
  `bun test --cwd modules/sensors`.
- **Verify:** simulators have no sensors, and the Android emulator has all but a
  real step counter (Extended controls › Virtual sensors). On a device, check
  flat (`z = -1`, pitch and roll 0), upright (`y = -1`, pitch π/2), and on its
  right side (`x = 1`, roll π/2) on both platforms, and that a push to its right
  starts with a negative `x` of the linear acceleration.
