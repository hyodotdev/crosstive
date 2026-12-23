# Bluetooth Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to Bluetooth.

- **Plain words for the standard's terms**: a characteristic is a value, and to
  subscribe is to watch. The docs name the standard's word once.
- **UUIDs come out short and in lower case** where the standard defines them
  (`180d`), and go in long or short. iOS ends an app that makes a `CBUUID` of
  another text, so every text is checked first.
- **Android takes one request at a time** for each connection and drops a second
  one without a word, so `Connection` makes them wait in a `Mutex`. The browser
  is the same. iOS keeps its own line.
- **A longer MTU is asked for at once on Android**, before the services: 20 bytes a
  write is what a connection starts with.
- **A search tells a device at most once a second** unless it announces something
  new. The systems tell each announcement, many a second.
- **`disconnected` is only for a connection that ended by itself.** Both systems
  also tell of one that the app ended.
- **iOS tells nothing to a connection when Bluetooth is turned off**, so the
  manager's state ends them. Some Android phones do the same.
- **Verify** on the web with Chromium's Bluetooth emulation, which has a device
  that answers. The iOS simulator has no Bluetooth.
