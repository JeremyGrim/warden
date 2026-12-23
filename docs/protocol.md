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
| `refusals` | Failure classes, short English and French labels, and the next gesture written to a refusal record. A refusal record only holds for the same commit. |
| `exits` | Exit codes for incomplete verification and a halted train. |
| `admission` | Exit 0 admits; exit 1 refuses for this train; any other exit, missing program, or timeout waits. The timeout is the default in seconds, and a project can configure another value. |

Do not treat these lists as a transition graph. For example, an admission refusal does not create a durable refusal record, and a deposit can be ready while its latest admission answer is `waiting`.
