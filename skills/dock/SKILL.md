---
name: dock
description: Docks a ready branch so that the factory takes it to the main branch, in a project ruled by Warden. Use it when an agent branch is finished and verified on its scope, when the user says "dock", "queue it for the train" or "ready for merge", or when a deposit comes back refused. French triggers include « dépose », « mets au train » and « au quai ».
---

# Dock a branch

Only the factory pushes to the main branch. An agent may push its own branch, never the main branch: it docks. Reply in the person's language.

## Before docking

1. **Rebase** on the remote main branch: `git fetch`, then `git rebase origin/<main branch>`. The main branch is `main_branch` in `config/factory.json`.
2. **Check your scope, and only it.** Run the tests of the packages you touched, and the typing of what you touched. Do not build the application, and do not run clippy or the tests of the whole workspace: that is the factory's job.
3. **Run the rules**: `node scripts/warden/rules.mjs`. No finding may be left.
4. Commit only your own files. Never `git add -A`, never `--no-verify`.

## The deposit

The dock is the `train-ready` folder next to the push slot: `.work/train-ready/` at the project's main root. That root is the parent of `git rev-parse --path-format=absolute --git-common-dir`. `node scripts/warden/status.mjs --json` gives its exact path (`dock.folder`).

The deposit is a `<session>.txt` file, one key per line:

```
tree     = <absolute path of the tree that carries the branch>
branch   = <branch name>
commit   = <the commit you checked: git rev-parse HEAD>
tasks    = <task ids, comma separated>
docked   = <dd/mm hh:mm>
scenario = <journey scenario, when the change shows on screen>
```

- `commit` is what the train takes, exactly. Commits you add after docking do not go up until you dock again.
- `priority = <number>` is set only on the person's word: a deposit with a priority leaves first, the lowest number first.
- Read the time on the workstation (`date`); never guess it.
- Two pending deposits at most per agent.

## Afterwards

- The factory takes four branches at most per train. When the branch goes up, the deposit moves to `taken/`, with the commit taken and where it went.
- A branch set aside gets `<session>.refusal.json` next to its deposit, and a `refused =` line. `status.mjs --agent <name> --json` gives it in `mine[].refusal`: the class, the step, the rule and paths, the first error, the log, and `next`:
  - `fix_and_redock`: fix it, check your scope again, commit;
  - `rebase_and_redock`: rebase on the main branch, check your scope again.

  Then write the new commit in the deposit (`commit = <git rev-parse HEAD>`): that alone puts it back in the queue. The refused line can stay. The same commit docked again stays refused.
- A branch that only conflicted with another branch of the batch waits for the next train, with no refusal.
- When the project declares an admission (`train.admission` in `config/factory.json`), the train asks it before taking your deposit. Every line of your deposit reaches it, those Warden does not read included (`praxis_work = …`). Not admitted, the deposit stays ready, with no refusal file: `status.mjs --agent <name> --json` gives `mine[].admission`, `{ state, cause, detail }`. `refused` means the project refused it for this train, for the `cause` given: act on that cause outside Warden; the same commit is asked again at the next train, with nothing to dock again. `waiting` means the admission did not answer: nothing to do, it is asked again.
- A halted train (`dock.halt` in the status) refused nobody: your deposit waits. When the halt is a red main branch and the cause is yours to repair, the repair is a deposit like any other.
- The factory never resolves a conflict in place of the author.
