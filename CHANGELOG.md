# Changelog

## 0.4.16 - 2026-12-23

### Added

- A generated `scripts/warden/protocol.json` ships the dock, admission, train, and refusal vocabulary in the kit for consumers such as Praxis. It includes English and French labels, exit codes, and the admission timeout. Each failure class says whether it sends the branch back to its author (`blames`, from `BLAMING_CLASSES` in `outcome.mjs`): only those have a next gesture; `transient`, `incomplete` and `baseline` blame nobody, halt the train, and give `next: null`. `tools/protocol.mjs` regenerates it from kit constants and message catalogs; its test rejects drift. Train behavior is unchanged.

## 0.4.15 - 2026-12-23

The disk cleanup can be read by another tool.

### Added

- **`disk.mjs clean --json`**: one JSON object on the standard output, and no line of text, for each mode (`--own`, `--tree <path>`, this tree with the `roots` and `builds`): `apply`, `deep`, `mode`, `roots[]` (`path`, `kind`: `root`, `own`, `tree` or `build`, `busy`, and `items[]`: `target`, `bytes`, `removed`, `refused`), `total` in bytes, and `error`: `null`, or `{ code, message }` when the command refuses (`not_own`, `misdeclared`, `not_a_tree`, `factory_own`), with exit code 1 as before. Without `--apply` it stays a dry run that removes nothing; without `--json`, the text is unchanged. See [docs/disk.md](docs/disk.md), a new page on the disk method.

## 0.4.14 - 2026-12-20

A project can admit each deposit before the train takes it, and the kit takes as the factory only a tree of the same project.

### Added

- **The project's admission of each deposit** (`train.admission` in `config/factory.json`, optional): `{ command, timeout_seconds }`. Once per ready deposit, after its commits are found and before the batch is chosen, the train runs the command with the deposit on its standard input as JSON: `deposit`, `tree`, `branch`, the `commit` taken, the `base` of the main branch, `tasks`, and `fields`, every line of the deposit file, those the kit does not read included (`praxis_work`). Exit 0 admits; 1 refuses for this train, with the first line of its output as the cause; any other code, no answer within `timeout_seconds` (30), or a program that cannot be found lets the deposit wait, refused by nobody. A configured admission never lets a deposit go up without a 0, and one deposit's answer never holds another. See [docs/admission.md](docs/admission.md).
- **An answer that holds one train only.** It lives in `<deposit>.admission.json`, never in a refusal file: the deposit stays ready, and the same commit is asked again at the next train. `status.mjs --json` gives it in `dock.ready[].admission` and `mine[].admission` (`state`, `cause`, `detail`), the interface in the Ready list of the dock, the train log and the history line say it. `watch` does not leave for a deposit held less than `train.retry_minutes` ago on the same commit.
- **What the kit writes is admitted by its content, without asking**: a `config-<name>.txt` whose commits change only `config/<name>.json`, a file that passes its schema; a `kit.txt` whose commits change only `scripts/warden/`, a folder that matches its `kit.json`. A deposit with such a name and other content is asked like the others. The factory's own branch (`--with`) is never asked.

### Changed

- A deposit keeps every `key = value` line in `fields`; a key may hold digits and `_`.
- The end-to-end trial is split: its harness in `tools/e2e-harness.mjs`, the admission scenario in `tools/e2e-admission.mjs`.
- **The kit takes as the factory only a tree of the same project.** `warden.factory` was read through every Git configuration and taken as it was: a global value, or one naming a tree of another repository, made that tree the factory (5 December 2026, a question from the Praxis team). The value is now taken only when it is set in the clone, names an existing folder at the top of a Git tree, and that tree is a worktree of the same clone or a separate clone that shares its push slot. One function reads it for the status, the train, a release, a version bump, the disk and the push hook, and the interface follows the same rule. It reads each folder on its own, even from the push hook of a linked worktree, whose absolute `GIT_DIR` would otherwise make any folder look like this clone.
- **A refused declaration is said, and opens nothing.** `status.mjs` gives `role: misdeclared`, distinct from `unset`, with `factory_declared` (the value) and `factory_refused` (`unreadable_scope`, `not_local`, `missing`, `not_a_tree`, `other_project`); `factory_tree` stays null. `unreadable_scope`: a Git older than 2.26 cannot say which configuration a value comes from (`git config --show-scope`); the value, or a separate clone's `warden.slot`, is refused rather than read as nothing declared, which would open the push to the main branch. The train, a release, a version bump and `disk.mjs clean --own` refuse with the cause and the gesture that repairs it, and the push hook refuses a push to the main branch from every tree. The interface shows "factory misdeclared" and raises a case to handle. `unset` still refuses nothing.

### Fixed

- The install has Git ignore `config/disk.local.json`, the budgets of one workstation: in a project that did not ignore it already, the file, once created, waited to be committed.

## 0.4.12 - 2026-11-24

The npm advisories no longer fail on a misread of the workstation.

### Fixed

- **A status of the advisory database that says something is read a second time**, two seconds later, without Git for Windows' folder cache (`core.fscache`); only the second read counts. Under the load of a train, the cache took a folder of the database for an empty one: Git said "could not open directory" and a file deleted, on a clone nobody had touched, and the check failed on the main branch at the start of two trains in a row. A change on disk stays, and still fails the check, now with the paths it found; a misread is said in one line and the check goes on.
- The refresh of the database the script describes works on its shallow clone: `fetch --depth 1`, then `reset --hard origin/main`. The `pull --depth 1` it described refused, the new tip sharing no history with the old one.

## 0.4.11 - 2026-11-23

A project Warden rules shows on the interface with no gesture.

### Added

- **The install lists the project on the workstation** the interface covers (`git config --global warden.projects`), by its main root, and says it. The plugin's session hook lists, once per clone, a project ruled before: one installed by an earlier kit, or from a tree whose global configuration could not be written. A mark in the clone's Git folder (`warden-listed.json`) keeps off the list a project the person removed from it. Before, only the page's own gesture listed a project: a project just installed did not appear.
- **A project whose main root still stands on a commit from before the install is read from its factory tree** (`warden.factory`), which follows the main branch: the page says "read from its factory" instead of "kit absent". Its identity stays the main root; the clone settings are still written from it.

### Changed

- The tests and the trial never write the workstation's global configuration: `git-env.mjs` gives their `git config --global` a throwaway file, which reads the real one through an include.

## 0.4.10 - 2026-11-23

Adopting Warden in a repository that already lives goes through in one pass: what it held before is named as debts, and only what is new refuses.

### Added

- **At adoption, the installer names what the repository already holds**, where each check reads it, dated: the Rust advisories in `config/deny.toml` (`[advisories] ignore`), the npm ones in `verify.npm_advisories.ignore`, the files over the lines or the size and the secret patterns in `config/rules.json`, listed under `_adopted`. Manifests that state two versions leave the single-version rule out: the install edits no product file. It says the possible keys it found, for the person to check and revoke if real, and what still refuses. Before, the first push of the install was refused for advisories the dependencies already had (adding `config/deny.toml` runs the dependency check), and the person or the agent had to name each finding by hand.
- **At adoption, each project step is tried once**, after the dependencies are installed: a step that fails on the repository as it stands is left out of `config/factory.json` and kept with its first error under `_adopted.failing`, to be declared again once repaired. Declared, it would have refused every push and halted every train. `install.mjs --no-adopt` copies the kit and its models only.
- The project steps the installer declares no longer run for `.gitignore` and `.gitattributes`: the install's own commit runs no product step.
- **The npm advisories read named debts** (`verify.npm_advisories.ignore`, `npm-audit.mjs --ignore`): listed, they no longer fail the check; a new one does.
- A finding of the rules carries a `detail` for tools (the lines, the size, the kind of secret).

### Changed

- **The setup goes through in one pass**: `onboard` in a repository without the kit runs `setup` instead of naming it; `setup` installs, names the debts, runs each step once and leaves out a step that fails today (`_adopted.failing`), commits, and pushes to the main branch through the hooks when no factory is declared yet, without a further question; then `factory-setup` when the person named the session the factory. `factory-setup` does its tree, its declaration, the slot and the dock without asking; the shared build cache and the CPU budget are proposed once at the end, never a precondition; the default budgets are kept to start.

## 0.4.9 - 2026-11-23

### Added

- **Updating the kit in one click**, from Health › Kit and hooks: when a newer kit of the workstation can install itself, a button docks it for the project. `kit-update.mjs` makes a tree of its own from the remote main branch, replaces `scripts/warden/` with the newest kit, commits it on a branch of its own under the hooks and deposits `kit.txt`; the train takes it up through every check, the kit tests included. Nothing is pushed, no tree changes branch. It refuses a kit edited on the main branch, a kit that is not older, a source kit that differs from its manifest, and a second update while the first waits. The newest kit is a project's own or the plugin's: the server picks it, the page never names a path. The first kit that can do it is 0.4.9: a kit before it is updated once more by `warden setup`, or by a project whose kit is 0.4.9 or later.
- The plugin's session hook leaves the plugin's folder beside its version in the clone (`warden-plugin.json`), where the interface finds the plugin's kit.

## 0.4.8 - 2026-11-23

Five options a project with its own long-standing rules needs before it moves under Warden.

### Added

- **Only the factory pushes to the main branch.** Once `git config warden.factory` names the factory tree, the push hook refuses a push to the main branch from any other tree, before it takes the slot, and says to dock. Before, the rule was written in AGENTS.md and the skills, and nothing checked it. With no factory declared, nothing changes.
- **A provenance file with names of its own**: `provenance.keys` gives the names the file uses for `elements`, `sources`, `origin`, `revision`, `path` and `"new"` (`{ "origin": "origine", "path": "chemin", "new": "neuf" }`). The message of an incomplete origin names them.
- **A registry in the shape of a product catalogue**: `registry.lists` gives the paths where the file names its components (`modules[].elements`, `benches`; `categories.*` by default), and `registry.names: "folder"` says it names them by folder alone, not `zone/name`.
- **The Cargo profiles of the CPU priority**: `train.cargo_profiles` lists the profiles whose binaries count as builds during a train, besides `deps`.
- **A release built outside the repository, and the latest kept**: `release.tree: "clone"` builds in a fresh clone outside the repository (`git config warden.releaseDir`, else the system's temporary folder), with its own Cargo target, deleted once the artifacts are copied; nothing untracked of the root reaches the build. `release.keep` removes the releases past the latest ones, by the moment each was built. `release.json` says where it was built (`built_in`).

### Changed

- The default Cargo profiles of the CPU priority are `debug` and `release`; `preview` is no longer in them. A project that builds with it names it in `train.cargo_profiles`.
- **Warden is ruled by its own kit**, like any project: `scripts/warden/` (the last released kit) and `config/` at the root, the kit's commit and push hooks, `npm test` declared as the check of the kit, the tools, the session hook and the manifests, the end-to-end trial in `verify.all`, and one version across the Claude Code manifest, the Codex manifest and `kit.json`. After a release, `node tools/install.mjs .` brings it to the new kit.

## 0.4.7 - 2026-11-23

### Added

- **The rules in the interface's health**: a fourth view, Rules, names each file the commit hook would refuse (over the line ceiling, a secret, a forbidden file or lockfile) or warn of (near the ceiling), with what is found, over the whole working tree, uncommitted files included. Before, the page did not show them, and `rules.mjs` only counted the warnings. It is read on that view only, every minute, since it reads every file.
- **`rules.mjs --json`**: the files read, the line ceiling and its warning threshold, every finding and every warning, as JSON; exit code 1 when there is a finding, as without `--json`.

### Changed

- **The interface wears the mark of ARKA LABS**, as its other products: the crimson tile with its white hexagon, and `Warden.` in Poppins Black with a crimson point; the page titles are in Poppins SemiBold. The two weights travel in the kit (`ui-poppins-600.woff2`, `ui-poppins-900.woff2`, under the SIL Open Font License, `ui-poppins-OFL.txt`) and the page serves them itself: still nothing loaded from outside (`font-src 'self'`).

## 0.4.6 - 2026-11-22

### Changed

- In Codex, the session notices call the skills as Codex does, with `$` (`$warden:onboard`, `$warden:setup`): Codex has no plugin commands and turns them into skills. The README, the architecture page and the `onboard` and `factory-setup` skills say the same.

## 0.4.5 - 2026-11-22

Warden is a Codex plugin as well.

### Added

- **The Codex plugin**: `codex plugin marketplace add JeremyGrim/warden`, then `codex plugin add warden@warden`. Codex reads the marketplace of the repository and gets the same skills (`warden:setup`, `warden:onboard`, ...). Its own manifest, `.codex-plugin/plugin.json`, is written by `tools/fingerprints.mjs` from the Claude Code one, which stays the only source of the version; `codex.test.mjs` refuses one that lags behind.
- **The session hook in Codex** (`hooks/codex-hooks.json`): Codex keeps only the `command` of a hook and drops its `args`, so the Claude Code form would start a bare `node`. The Codex form is a full command where Codex replaces `${PLUGIN_ROOT}`, safe for the PowerShell that runs `commandWindows`. Its notices name the skills as Codex lists them (`--host codex`). Codex runs it once the person approves it.
- **`tools/codex-check.mjs`**: the plugin played in a real Codex, in a throwaway Codex home: installed with Codex's own commands, its hook and skills listed by the Codex app server, the hook run the way Codex runs it. No model turn, and the person's Codex configuration is never read or written.

### Changed

- The `setup`, `factory-setup` and `onboard` skills say where Codex differs: where the skill folder is given, and how the factory starts without plugin agents.

## 0.4.4 - 2026-11-21

The four gaps the interface named are filled.

### Added

- **The decisions of the factory** (`decision.mjs`): a product choice the factory may not take is raised once, as a title, a question, a few options and a file of the work folder for context, in `.work/decisions/`. The person answers it from the interface or with `decision.mjs answer` (an option, a note, or both); the factory acts on the answer within its authority and closes it with what it did. `status.mjs` counts them (`decisions`). The factory profile and the `factory-shift` skill say when to raise one.
- **A change of the project configuration, deposited** (`change.mjs`, `schema.mjs`): `config/factory.json`, `rules.json` and `disk.json` have a shape the kit checks (a wrong type or a missing key blocks; a key the kit does not read is said). `change.mjs deposit` commits the new text on a branch of its own, in a tree of its own made from the remote main branch, under the hooks, and docks it for the train; nothing is pushed, no tree changes branch. The interface checks and deposits from its configuration view.
- **Cleaning one other tree** (`disk.mjs clean --tree <path>`): one tree of the clone, or of a folder declared with `warden.agentTrees`, and nothing else; never the factory tree, which cleans itself with `--own`. The interface lists then cleans a tree from its health view and from a removable worktree waiting for the person.
- **The plugin version, seen from the kit**: the plugin's session hook leaves it in the clone's Git folder (`warden-plugin.json`), written when it changes. The interface says a kit behind the plugin, and shows the plugin version beside the kit's.

## 0.4.3 - 2026-11-21

### Added

- **The interface** (`ui.mjs`, `ui.html`, `ui.css`, `ui-*.mjs`): a local page for the person, served by the kit, covering every project of the workstation (`git config --global warden.projects`), each read by its own kit. It shows what waits for the person and nothing else, the train under way or its halt, the dock, the history and its measures, the disk, the kit, the version, the releases and the configuration. It runs only the gestures that bypass nothing: a dry run, the factory's own cleanup, reading the version, a release, turning the hooks on, the workstation settings, and marks kept in the clone's Git folder. It listens on 127.0.0.1 only, behind the token of its address, and loads nothing from outside. See `docs/interface.md`.
- **`npx github:JeremyGrim/warden setup|install|ui`** (`tools/cli.mjs`): the kit installed, or the interface opened, without the Claude Code plugin and without publishing anything.
- `disk.mjs report --json [--quick]`: the disk measures, the trees, the alerts and the memory free to commit, for the interface.
- The train under way in `.work/train-ready/_train.json`, given by `status.mjs` (`dock.train`, with whether its process lives).
- Each train line of the history says how it ended (`outcome`: `done`, `halted`, `stopped`), which branches wait for a neighbour (`pending`), and its log.

## 0.4.2 - 2026-11-21

### Fixed

- **A halt that persists is said.** Each train that met an incident wrote the halt anew, with a new `at` and `noticed: false`. Retried every `train.retry_minutes` (10), a `transient` or `incomplete` halt never reached `train.halt_notice_minutes` (30): a missing tool was never said, and the halt's `at` gave its latest train, not its beginning. The same halt again (same class, reason and step) now keeps when it began and whether it was said; `last` gives the latest train that met it, and the retry counts from it.

## 0.4.1 - 2026-11-21

Versions now move within the 0.4 line.

### Added

- **The factory's version bump** (`version.mjs`): `show` gives the version of every manifest, its line and the next one; `bump` writes the next patch in every manifest at once, refreshes the workspace entries of `Cargo.lock` offline and a `package-lock.json`, and commits it on the factory's branch `warden/version-x.y.z`, for the train to take with `--with`. It works in a tree of its own. The line is `version.line` in `config/factory.json`, by default the current major.minor; leaving it is the person's decision. The manifests are `version.files`, else `versions` of the rules, else `package.json`, `Cargo.toml` and `.claude-plugin/plugin.json`.
- A release is labelled by default with the version its commit carries (`v0.4.1`).

### Fixed

- The README badge said 0.3.0, and its merge train section still described the refused line and a train that stops.
- `docs/skills.md` counted eleven skills; there are ten.
- `docs/merge-train.md` said a batch of four costs at most two extra trials: it takes two to four, depending on where the culprit stands.

## 0.4.0 - 2026-11-21

Less coordination: an agent produces, submits, fixes and gets its work integrated without a person relaying anything, whenever the rules and the results say what comes next.

### Added

- **A class for every failure**: `violation`, `defect`, `conflict`, `transient`, `incomplete`, `baseline` (`outcome.mjs`). The class decides what follows.
- **Workstation incidents** (os error 1455, LNK1102, a file held, a full disk, the network, a killed process) are replayed once, at push and in the train. An incident that survives its replay is judged on the main branch alone: the branch is refused only when the main branch passes. A project adds its own patterns with `verify.transient_patterns`.
- **"Not run" is never "passed"**: a check that could not run (a tool absent, no advisory database) is said and recorded. `verify.when_missing`: `record` (default) lets the commit go and names what was not verified in its notes; `block` makes the push and the train wait. `verify.mjs files`, `advisories` and `all` exit with 3 in that case.
- **Structured refusals**: `<session>.refusal.json` next to a deposit set aside: class, step, rule, paths, first error, log, refused commit, base, train, and `next` (`fix_and_redock`, `rebase_and_redock`). `status.mjs --json` gives it in `mine[].refusal`.
- **Return on a new commit**: a refused deposit leaves again once it names another commit. No line to erase; the same commit docked again stays refused.
- **Halts that blame nobody** (`_halt.json`, exit code 75), seen by every agent in its status:
  - a red main branch halts the train until the main branch moves or the dock changes; the repair is a deposit like any other, and the train does not leave for nothing meanwhile;
  - low memory halts it until the memory is back;
  - an incident, or a blocked check that could not run, halts it for `train.retry_minutes`.
- **`watch`** waits for what can lift a halt, and says it once past `train.halt_notice_minutes`, with exit code 75.
- **A dead interrupted train is recovered** by the next train; `recover` stays for the hand.
- **`guards.mjs`**: the project's script tests and the kit fingerprint run on every push and trial; the kit's own tests only when a kit file, Node, Git or the platform changed since they last passed in the clone. Measured on the trial: about 22 s to 0.1 s per push.
- **`disk.mjs clean --own`**: the factory cleans what regenerates in its own tree without asking anyone. It refuses in any other tree.
- **The local history** (`.work/warden-history.jsonl`, `history.keep_days`) and `status.mjs --history [--days N]`: integrations per day, delay from the dock to the main branch, refusals by class, halts, trials per train, verification cost per integration, costliest steps, pushes, guards spared, what was not run.
- **The release** (`release.mjs build --commit <sha>`, skill `release`): a commit of the main branch built in `.work/release-tree`, never the train tree; `SHA256SUMS`, `release.json`; optional signature and its check, whose output is written nowhere. Publishing stays the person's decision.
- **Apache License 2.0.**

### Changed

- When the advisories fail on the main branch alone, each trial checks them first instead of stopping the train: only a batch that repairs them goes up.
- The rules model no longer carries the `docs` doctrine nor forbids `.claude`, `.codex` and `.agents`: they belonged to the repository Warden comes from. `docs/configuration.md` gives the `docs` section to add back.
- A train set aside by the memory, a red main branch or an incident now exits with 75 instead of 1.

### Migration

- No configuration key is required. A project's `config/` is kept as is by the installer.
- The pre-push hook: the installer replaces a hook left exactly as kits up to 0.3.0 wrote it. A hook the project changed is kept: replace its `node --test "scripts/**/*.test.mjs" || exit 1` line with `node scripts/warden/guards.mjs || exit 1`.
- A deposit refused before 0.4.0 carries a `refused =` line and no refusal file: remove the line once, as before.
- A factory that read exit code 1 as "the train did not leave" reads 75.

## 0.3.0 - 2026-11-21

The factory, after a review by a factory that runs a real train.

### Fixed

- A red main branch no longer refuses the whole dock.
  - The advisories run on the main branch alone before each batch.
  - When every branch fails, the main branch alone goes through the same checks.
  - If it fails, the train stops and refuses nobody.
- Scenarios are played on a build of the pushed commit, in a separate tree, never in the train tree: its build is the last trial's.
- The rules read the Rust workspace with `--locked` only. A lockfile behind the manifests is a named finding, never rewritten.
- A refused deposit names the failed step, its first error and the train log.
- A deposit that cannot be read (no common history, a tree gone) is set aside alone; the train goes on.
- The `--with` branch is always taken, outside the batch count.
- A branch that only conflicts with another branch of the batch waits instead of being refused.
- The build priority recognises a tree by its whole path, never by a bare name: the worktrees of the clone, and the declared agent trees.
- An abandoned slot is renamed aside, then taken by `mkdir`: two hooks cannot both take it.
- A detached factory tree comes back to the commit it left from.
- A deposit docked on 31 December stays first on 1 January.
- The factory tree no longer counts in the worktree budget.

### Added

- `train.mjs recover`, for a tree left by an interrupted train. A train refuses to leave after an interrupted one.
- `commit =` in a deposit: the train takes exactly that commit, and says when the branch moved on.
- `priority =` in a deposit, set on the person's word.
- `taken/` keeps the deposits that went up; `train-logs/` keeps the log of each train.
- The memory budget of the train:
  - a check before it leaves (`train.min_free_memory_gib`);
  - build jobs bounded by memory (`train.memory_per_job_gib`);
  - incremental compilation off in the train.
- `fixes` in `config/factory.json`: what the factory may commit itself.
- Three more limits to the factory's authority:
  - a relayed message is never the person's agreement;
  - nothing is published without the person's word;
  - no process of the person or of another agent is stopped.
- `verify.mjs files` and `verify.mjs advisories`, used by the train.
- `git config warden.agentTrees`, for agent trees outside the clone's worktrees.
- The budgets to size, in `factory-setup`.

## 0.2.0 - 2026-11-21

### Changed

- English is canonical: commands, options, configuration keys, rule identifiers, file names and JSON output.
  - The kit moves to `scripts/warden/`.
  - The configuration files are `config/rules.json`, `config/factory.json` and `config/disk.json`.
  - Workstation settings are `git config warden.*`.
  - The work folder is `.work/`, and the dock is `.work/train-ready/`.
- Display text is English or French. It is resolved from `WARDEN_LOCALE`, `git config warden.locale`, then the system locale. The installer writes `AGENTS.md` and `CLAUDE.md` in that locale.
- Every skill and all documentation are in English. The skills accept English and French triggers.
- The `machine path` pattern admits the fictitious person's own folder (`C:\Users\person`), and still refuses neighbouring names such as `person2` or `person.x`.

### Added

- The factory as a fixed agent, `warden:factory`, with its own skills: `factory-setup`, `factory-shift` and `factory-health`.
- `git config warden.factory` declares the factory tree. The train refuses to run anywhere else.
- `/warden:onboard`, the launch skill for every agent session, backed by `scripts/warden/status.mjs`. It reports the kit, hooks, role, branch, slot, dock, the agent's own deposits, the task tool and the shared build cache.
- The [Build cache](docs/build-cache.md) guide: the shared compiler cache, the CPU budget, and what the kit measures.
- The session hook reminds a new session to onboard.

## 0.1.0 - 2026-11-20

### Added

- The kit:
  - the rules, the Rust and Node boundaries, the push verification, the push slot;
  - the dock and the merge train, the disk guard, the train's CPU priority, and npm advisories compared on the workstation.
- The rules also cover the component registry, debts that only shrink, and chokepoints.
- The installer, with its fingerprint manifest. It refuses to overwrite an edited kit script.
- The Claude Code plugin, with five skills and one session hook.
- The end-to-end trial on blank Rust + Node and Node-only projects.

### Fixed

These issues were found while proving the kit:

- a `node --test` step no longer inherits a parent runner's context;
- machine paths with doubled separators are refused;
- the hooks stay LF on Windows clones.
