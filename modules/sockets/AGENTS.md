# Sockets Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to Sockets.

- **Calls instead of events**: `read`, `accept`, and `receive` wait for the next
  thing. An app that is slow slows the sender down, since bytes wait in the
  system, and nothing gets lost before a listener is there.
- **`close` is no failure.** A call that waits when the app closes returns `null`.
- **TCP on iOS is `NWConnection`**, not `NetworkConnection`, which needs iOS 26.
  `waiting` is a failure for us, except while the question about the local network
  is open: the system does not tell the question from a refusal.
- **UDP on iOS is a system socket.** The Network framework ties each connection to
  one other device, so it cannot answer whoever writes.
- **Java checks the certificate but not whose it is**, unless
  `endpointIdentificationAlgorithm` is `HTTPS`.
- **Android 17 asks the user about the local network** once an app targets it. The
  template targets 36, where `INTERNET` is enough.
- **Verify** with the suite, which talks to itself over `127.0.0.1`.
