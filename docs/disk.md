# Disk

`scripts/warden/disk.mjs` tools the disk method. Its budgets are in `config/disk.json`, and in `config/disk.local.json` for what belongs to one workstation (see [Configuration](configuration.md#configdiskjson)).

| Command | What it does |
|---|---|
| `disk.mjs report [--root <repo>]... [--build <folder>]...` | Measures each tree: free space, build, `node_modules`, history, worktrees, against the budgets |
| `disk.mjs report --json [--quick]` | The same for this tree, as one JSON object, for the interface |
| `disk.mjs guard [--warn]` | Says the budgets exceeded; exit code 1 unless `--warn` |
| `disk.mjs clean [--deep] [--apply] [--root <repo>]... [--build <folder>]...` | Lists, then removes, what regenerates in this tree, the `roots` and the `builds` |
| `disk.mjs clean --own [--deep] [--apply]` | The factory tree alone, from the factory tree |
| `disk.mjs clean --tree <path> [--deep] [--apply]` | One other tree of the clone alone, on the person's gesture |
| `disk.mjs clean ... --json` | Any of the three, as one JSON object |

## Cleaning

`clean` is a dry run until `--apply` is given: it lists, and removes nothing. It removes what regenerates quickly: the incremental build folders, `target/tmp`, `node_modules/.cache` and `coverage`. `--deep` takes the whole build folder and `node_modules`.

It never follows a link and never leaves the root: a target that is a link elsewhere, or that holds a link, is refused. It never removes a worktree, and never touches the shared build cache, which bounds itself. With `--apply`, a tree where a build is running is left alone, with exit code 1. Each tree is checked on its own, so a build in one tree does not hold the others back.

- `--own` refuses in any tree but the declared factory tree, and when the factory declaration is refused.
- `--tree <path>` takes an absolute path to a tree of the clone, or to a tree of a folder declared with `git config warden.agentTrees`. It cleans that tree alone, never the tree it runs from as well, nor the `roots` and `builds` of the workstation, and never the factory tree.

## `clean --json`

With `--json`, the command writes one JSON object to its standard output, and no line of text. Without it, the text output is unchanged.

```json
{
  "apply": false,
  "deep": false,
  "mode": "workstation",
  "roots": [
    {
      "path": "C:\\work\\project",
      "kind": "root",
      "busy": null,
      "items": [
        { "target": "C:\\work\\project\\target\\debug\\incremental", "bytes": 1825361100, "removed": false, "refused": null },
        { "target": "C:\\work\\project\\target\\tmp", "bytes": 0, "removed": false, "refused": "\"C:\\work\\project\\target\\tmp\" is a link" }
      ]
    }
  ],
  "total": 1825361100,
  "error": null
}
```

| Field | Meaning |
|---|---|
| `apply` | `true` when the targets were removed; `false` for a dry run, which removes nothing |
| `deep` | `--deep` was given |
| `mode` | `workstation` (this tree, the `roots` and the `builds`), `own` (`--own`) or `tree` (`--tree`) |
| `roots[]` | One entry per folder visited, in order: this tree and the roots first, then the builds |
| `roots[].path` | Its absolute path |
| `roots[].kind` | `root` (this tree or a root, in `workstation` mode), `own`, `tree`, or `build` (a build folder outside any repository) |
| `roots[].busy` | With `--apply`, why the folder was left alone (a build running), else `null`. Its `items` are then empty, and the exit code is 1 |
| `roots[].items[]` | Each target: `target` (absolute path), `bytes`, `removed` (`true` once removed), `refused` (why it was not touched, else `null`) |
| `total` | In bytes: what would be removed (dry run), or what was removed (`--apply`). Refused targets do not count |
| `error` | `null`, or the refusal that stopped the command before any folder: `{ code, message }`. The exit code stays 1, and `roots` is empty |

`error.code` is one of:

| Code | When |
|---|---|
| `not_own` | `--own` from a tree that is not the declared factory tree |
| `misdeclared` | `--own` while the factory declaration is refused (`status.mjs` says `role: misdeclared`) |
| `not_a_tree` | `--tree` names a relative path, a folder that does not exist, or a folder that is no tree of the clone |
| `factory_own` | `--tree` names the factory tree, which the factory cleans itself with `--own` |

`message` is the sentence the text output prints, in the workstation's language.
