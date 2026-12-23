# LocalDiscovery Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to LocalDiscovery.

- **iOS uses two systems.** `NWBrowser` searches, since it goes on after the user
  allowed the local network. The address and the announcement come from `dnssd`: the
  Network framework tells an address only of an open connection, and announces only
  its own port.
- **The same announcement again replaces the one before**, which has to end first. iOS
  does not answer one that repeats another within a second, and Android keeps both, the
  second as `Name (2)`.
- **iOS does not tell a refusal from an open question.** The app is inactive while
  the question is on the screen, so one that stays active for 3 seconds without an
  answer was refused.
- **Before Android 14 the system resolves one service at a time**, so calls wait in a
  `Mutex`. From 14 on, `registerServiceInfoCallback` replaces it.
- **Android writes the type with dots around it** in its answers. The module gives
  back the one the app asked for.
- **Verify** with the suite, which finds what it announces itself. The iOS simulator
  asks no question about the local network.
