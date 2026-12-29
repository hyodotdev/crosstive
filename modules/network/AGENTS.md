# Network Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to Network.

- **One source per platform.** iOS and tvOS run one `NWPathMonitor` while a
  `state()` call waits or a listener is subscribed, and stop it afterwards; a
  stopped monitor cannot restart, so the next call makes a new one and waits
  for its first path. Android reads `activeNetwork` for `state()` and uses
  `registerDefaultNetworkCallback` for `changed`. No deprecated `NetworkInfo`.
- **`changed` reports changes only.** The state when the event starts is the
  baseline, never emitted: on iOS the first path of a new monitor, on Android
  the snapshot taken before `registerDefaultNetworkCallback` (which then
  reports the current network again), on the web the state when the listener
  is added. Each platform drops a state equal to the last one.
- **`ipAddress`** reads the interface the path prefers: on iOS `getifaddrs`
  filtered to `availableInterfaces.first?.name`, on Android the
  `LinkProperties` of `activeNetwork`. IPv4 first, else the first IPv6 that is
  not link-local. With a VPN it is the tunnel's address. Not on the web.
- **`cellular`** reads the subscription that carries data. iOS returns `--` for
  the carrier since 16.4, so the module does not ask. Android reads the
  generation with `READ_BASIC_PHONE_STATE`, granted at install from Android 13;
  the older `READ_PHONE_STATE` would show a prompt, so it is not used.
- **`isAirplaneModeAndroid`** reads `Settings.Global.AIRPLANE_MODE_ON`.
- **VPN on iOS** has no system flag. The module reports `vpn` when the path's
  preferred interface (the first of `availableInterfaces`, which Apple orders by
  preference) is of type `other` and named `utun`, `ipsec`, or `ppp`. Interface
  names are public but documented for logging; check this on a device with a
  VPN after an iOS update.
- **`internetReachable` on Android** is `NET_CAPABILITY_VALIDATED`. A network
  the system blocks for the app (Data Saver in the background, a lockdown VPN)
  reports `none`, as `activeNetwork` does; from Android 10 the callback waits
  for the blocked status of a new network before it emits.
- **`constrained` on Android** is true only when Data Saver restricts this app
  on a metered network (`RESTRICT_BACKGROUND_STATUS_ENABLED`); an exempted app
  gets `false`. A dynamic receiver of `ACTION_RESTRICT_BACKGROUND_CHANGED`
  reports a change of Data Saver.
- **Web:** `expensive` and `internetReachable` are always `null`. `kind` is
  `other` in browsers without `navigator.connection.type` (all but Chromium on
  Android and ChromeOS).
- **Verify:** most conformance cases run without a person. Some need the
  device `online`, in airplane mode with Wi-Fi off (`offline`), or a change of
  network while the case runs (`network-change`: toggle Wi-Fi). The simulator
  follows the Mac's network.
