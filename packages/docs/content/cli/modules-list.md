---
title: crosstive modules list
description: List the installed Crosstive modules and what each one requires from the app.
generated: flags modules list
---

```bash
npx crosstive modules list
```

```text
@crosstive/crypto 0.0.1 (rust, android + ios + tvos + web)
@crosstive/device 0.0.1 (platform, android + ios + tvos + web)
  android needs android.permission.USE_BIOMETRIC for authenticate
  ios needs NSFaceIDUsageDescription for authenticate
@crosstive/kv 0.0.1 (rust, android + ios + tvos + web)
```

Lists the Crosstive modules among the app's `dependencies` and
`devDependencies`: the package, its version, whether it is implemented in
Rust or per platform, its platforms, and each permission or
`Info.plist` key it requires with the members that need it.

It reads `node_modules` and writes nothing. When a dependency is not
installed it fails with `DEPENDENCIES_NOT_INSTALLED`.

## Output

```json
{
  "ok": true,
  "data": {
    "modules": [
      {
        "package": "@crosstive/device",
        "name": "Device",
        "version": "0.0.1",
        "kind": "platform",
        "status": "implemented",
        "platforms": ["android", "ios", "tvos", "web"],
        "requires": [
          {
            "platform": "ios",
            "value": "NSFaceIDUsageDescription",
            "members": ["authenticate"]
          }
        ]
      }
    ]
  }
}
```
