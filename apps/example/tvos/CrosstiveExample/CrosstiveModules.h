// What the app calls in installed modules, for Swift to see. Every build
// writes it from the modules that set `startsAtLaunch`.
void cts_diagnostics_launch(void);
void cts_host_launch(void);
void cts_updates_launch(void);
