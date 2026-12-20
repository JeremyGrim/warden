# Admission

A project can ask its own question before the train takes a deposit: is this work closed in the task tracker, reviewed, expected? Warden knows nothing of the answer's reasons. It runs one command per ready deposit and reads its exit code. The key is optional: without it, the train behaves as before 0.4.14.

## The key

In `config/factory.json`:

```json
"train": {
  "admission": { "command": ["praxis-warden-admission"], "timeout_seconds": 30 }
}
```

| Key | Meaning |
|---|---|
| `command` | An array, program first, as `train.install` and `train.build`, run in the factory tree. The file is committed: name a program on the `PATH` or a path relative to the project, never a path of one workstation (the rules refuse it as a machine path). `node` is the running Node. On Windows, a program without an extension is looked for with `PATHEXT` and goes through the shell |
| `timeout_seconds` | How long one answer may take, an integer of at least 1 (30). Past it, the command and what it started are stopped |

`change.mjs check config/factory.json` checks the shape before the change is deposited.

## When it is asked

Once per ready deposit, at each train, after the train has found the deposit's commits (`locate`) and before it chooses its batch. It runs in the factory tree. A deposit that cannot be located is set aside as before, without asking.

It is never asked for:

- the factory's own branch, taken with `--with`;
- a deposit the kit writes, recognised by its content, not its name:
  - `config-<name>.txt`: its commits change only `config/<name>.json`, one of the three configuration files, and that file passes its schema at the docked commit;
  - `kit.txt`: its commits change only `scripts/warden/`, and that folder at the docked commit holds exactly the files its `kit.json` lists, with their fingerprints.

  A deposit with one of these names and any other content is asked like the others.

## What it receives

One JSON object on its standard input, followed by a line break:

```json
{
  "deposit": "CL-WIN-02.txt",
  "tree": "C:\\work\\trees\\cl-win-02",
  "branch": "feature-x",
  "commit": "<the commit the train takes, 40 hex>",
  "base": "<the commit of the main branch the train starts from>",
  "tasks": ["T-12"],
  "fields": { "tree": "…", "branch": "…", "commit": "…", "tasks": "T-12", "docked": "10/12 09:41", "praxis_work": "01M9…" }
}
```

`fields` holds every `key = value` line of the deposit file, those Warden does not read included. Keys are in lower case, and may hold letters, digits and `_`.

## What it answers

| Exit | Meaning | What the train does |
|---|---|---|
| `0` | admitted | the deposit may join the batch, and goes through every check as before |
| `1` | refused for this train | the deposit stays out of this train. The cause is the first non-empty line of the standard output (300 characters at most). With none, the cause says so, with the first line of the error output |
| any other code, past `timeout_seconds`, a program that cannot be found | no answer | the deposit waits for the next train, refused by nobody (class `transient`). The train log and the state say what happened |

An admission that is configured never lets a deposit go up without a `0`. The other deposits of the train are never held by another one's answer.

## Where the answer lives

`<deposit>.admission.json`, next to the deposit in the dock:

```json
{
  "state": "refused",
  "commit": "<the commit asked about>",
  "base": "<the main branch commit>",
  "cause": "PRX-12: the task is not closed",
  "detail": null,
  "exempt": null,
  "at": "2026-12-10T09:42:10.512Z",
  "train": "2026-12-10-09-42-03",
  "log": "<the train log>"
}
```

- `state`: `admitted`, `refused` or `waiting`. `cause` is the refusal's cause; `detail` says why there was no answer (`exit code 2`, `no answer within 30 s`, `program not found: …`). `exempt` is `config` or `kit` when the deposit was admitted by its content.
- It is not a refusal. A refusal (`<deposit>.refusal.json`) holds as long as the deposit names the refused commit. An admission answer holds for one train only: at the next train, the same commit is asked again. The deposit stays among the ready ones the whole time.
- The train removes it when the deposit goes up, when the deposit leaves the dock, and every answer when the key is removed from the configuration.

## Where it shows

- `status.mjs --json`: each ready deposit (`dock.ready[]`, and `mine[]`) carries `admission` when the latest answer for its current commit was a refusal or no answer: `{ state, cause, detail, commit, at, log }`. Otherwise `admission` is `null`. It shows only while the key is set.
- `status.mjs --agent <name>`: the refusal's cause, or what went wrong, next to the deposit.
- The local page: in a project's **Train** tab, **Dock and decisions**, the **Ready** list: the order column says `not admitted` or `admission silent`, and the deposit's details give the cause.
- The train log: one line per deposit not admitted, with its cause or what went wrong, and the command's own output.
- The history line of the train: `admission`, the deposits not admitted and their state.

## How often it is asked

At each train. `watch` does not leave for a deposit whose latest answer, for its current commit, is a refusal or no answer, less than `train.retry_minutes` ago (10). Docking a new commit, another deposit, or that delay passing makes it leave again.
