// What the app calls in installed modules, for Swift to see. Every build
// writes it from the modules that set `startsAtLaunch`.
void cts_app_intents_launch(void);
void cts_background_location_launch(void);
void cts_background_tasks_launch(void);
void cts_calls_launch(void);
void cts_diagnostics_launch(void);
void cts_firebase_analytics_launch(void);
void cts_firebase_crashlytics_launch(void);
void cts_firebase_messaging_launch(void);
void cts_firebase_remote_config_launch(void);
void cts_host_launch(void);
void cts_image_picker_launch(void);
void cts_updates_launch(void);
