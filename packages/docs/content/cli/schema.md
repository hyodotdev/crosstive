---
title: crosstive schema
description: Print the JSON Schema of any command's input, of crosstive.json, and the CLI's code tables.
generated: flags schema
---

```bash
npx crosstive schema build --json
npx crosstive schema modules list --json
npx crosstive schema config
npx crosstive schema --json
```

| Argument                                     | Prints                                                                        |
| -------------------------------------------- | ----------------------------------------------------------------------------- |
| A command, such as `build` or `modules list` | The JSON Schema of that command's input                                       |
| `config`                                     | The JSON Schema of `crosstive.json`                                           |
| Nothing                                      | Every command and `config`, plus the exit codes, error codes, and finding IDs |

It reads no file and uses no network, so a script or an agent can ask the
installed CLI what it accepts instead of parsing `--help`.

## Reading a command schema

Each flag is a property with a camelCase key.

```json
{
  "title": "crosstive create",
  "type": "object",
  "required": ["dir"],
  "properties": {
    "dir": { "type": "string", "x-position": 0 },
    "packageManager": {
      "type": "string",
      "enum": ["npm", "yarn", "pnpm", "bun"],
      "x-flag": "--package-manager"
    }
  }
}
```

- `x-flag` is the flag as you type it.
- `x-position` is the index of a positional argument.
- `enum` lists the values a flag accepts.

The flag tables on this site are built from this output.
