# Train protocol vocabulary

`scripts/warden/protocol.json` is the kit's machine-readable vocabulary for a consumer such as Praxis. It describes values Warden emits; it does not add another train mode. Run `node tools/protocol.mjs` in the Warden source repository to regenerate it, then `node tools/fingerprints.mjs` to include it in `kit.json`. The generator reads exported values from the kit and labels from the English and French message catalogs. The test rejects a stale file.

The root `schema` is the JSON format version and `kitVersion` is the plugin version. Consumers should check `schema` before reading the other fields. All identifiers and keys are English and stable within that schema.

| Field | Meaning |
|---|---|
| `dock.states` | A deposit ready for a train, held by a refusal, or archived in `taken/` after it went up. An incomplete deposit is not ready. |
| `dock.admissionStates` | The optional admission command's answer: `admitted`, `refused`, or `waiting`. Its refusal holds for one train only. |
| `dock.exemptions` | Content-checked configuration and kit deposits that bypass admission. An exemption is recorded with an admitted answer. |
| `train.haltClasses` | Causes written to `_halt.json`: red main branch (`baseline`), workstation incident (`transient`), or a check that could not run (`incomplete`). |
| `train.haltReasons` | A more specific halt reason where present; currently `memory` under `transient`. A missing tool is represented by `incomplete`. |
| `train.outcomes` | Values in a train history entry: `done`, `halted`, `stopped`. |
| `refusals` | Every failure class, with a short English and French label (`label.en`, `label.fr`), `blames` and `next`. |
| `refusals.*.blames` | `true` when the class sends the branch back to its author: the train writes a refusal record next to the deposit, which holds while the deposit names the refused commit. That is `violation`, `defect` and `conflict`. `false` when it blames nobody and refuses nothing: a workstation incident is replayed once, then the main branch alone says whose it is (`transient`); a check that could not run halts the train or is recorded as not run, as `verify.when_missing` says (`incomplete`); a red main branch halts the train until the main branch or the dock changes (`baseline`). Those three are the `train.haltClasses`. |
| `refusals.*.next` | The next gesture the refusal record gives its author, for a class that blames: `fix_and_redock` or `rebase_and_redock`. `null` for a class that blames nobody: the author has nothing to do. |
| `exits` | Exit codes for incomplete verification and a halted train. |
| `admission` | Exit 0 admits; exit 1 refuses for this train; any other exit, missing program, or timeout waits. The timeout is the default in seconds, and a project can configure another value. |

Do not treat these lists as a transition graph. For example, an admission refusal does not create a durable refusal record, and a deposit can be ready while its latest admission answer is `waiting`.
