// What the kit reads from the project. Nothing that describes the project is written in a script: the rules live in
// config/rules.json, the factory in config/factory.json, the disk budgets in config/disk.json. A missing section is
// not checked. What belongs to one workstation (a path, a tool) is set with `git config warden.<key>` and is never
// committed.

import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { t } from './messages.mjs';

// The kit lives in scripts/warden/ of the project: the root is two folders up.
export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

export const FACTORY_DEFAULTS = {
  main_branch: 'main',
  remote: 'origin',
  work_dir: '.work',
  slot: { name: 'push-slot', log: null },
  // `when_missing`: what a check asked for and not run does. `record`: the commit goes up marked "not run"; `block`:
  // it waits. Never counted as passed either way.
  verify: { rust: null, npm_advisories: null, steps: [], all: [], when_missing: 'record', transient_patterns: [] },
  train: {
    branch: 'warden-train', dock: 'train-ready', max_batch: 4, install: null, build: null, min_free_memory_gib: 8, memory_per_job_gib: 2,
    // A halted train tries again after `retry_minutes`; past `halt_notice_minutes`, `watch` says it once.
    retry_minutes: 10, halt_notice_minutes: 30,
    // The Cargo profiles whose binaries count as builds for the CPU priority (`target/<profile>/`).
    cargo_profiles: ['debug', 'release'],
    // Test reporter for guard scripts: 'dot' (default, one dot per test) or 'spec' (verbose with assertions).
    guards_reporter: 'dot',
    // The project's admission of each ready deposit (admission.mjs): `{ command, timeout_seconds }`. Null: none asked.
    admission: null,
  },
  history: { keep_days: 90 },
  // The version line the factory bumps within (`"0.4"`, a string), and the manifests when the usual ones are not
  // enough (`files`: `{ file, read }`). Null: the line is the current major.minor (version.mjs).
  version: null,
  // The factory's release: `build` (a command), `artifacts` (paths, `*` in the last segment), `sign` and
  // `check_signature` (optional commands; `{file}` is each artifact), `tree` (`worktree` by default, or `clone`: a fresh
  // clone outside the repository) and `keep` (the latest releases kept). Null: no release.
  release: null,
  // What the factory may commit itself, on its own branch taken with `--with`: everything else goes back to the author.
  fixes: ['version', 'lock', 'generated'],
};

export function readJson(path, fallback = null) {
  if (!existsSync(path)) return fallback;
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    throw new Error(`${path}: unreadable JSON (${error.message})`);
  }
}

// The project's factory: each section completes the default one, key by key.
export function readFactory(root = ROOT) {
  const given = readJson(join(root, 'config', 'factory.json'), {});
  const D = FACTORY_DEFAULTS;
  return {
    ...D,
    ...given,
    slot: { ...D.slot, ...given.slot },
    verify: { ...D.verify, ...given.verify },
    train: { ...D.train, ...given.train },
    history: { ...D.history, ...given.history },
  };
}

// Two paths name the same tree, whatever their separators and case.
export const sameTree = (a, b) => resolve(a).toLowerCase() === resolve(b).toLowerCase();

// A workstation setting, never committed: `git config warden.<key>`.
export function stationSetting(key, root = ROOT) {
  const out = spawnSync('git', ['config', '--get', `warden.${key}`], { cwd: root, encoding: 'utf8', windowsHide: true });
  return out.status === 0 ? out.stdout.trim() || null : null;
}

// The variables that point Git at a repository. A hook started from a linked worktree exports GIT_DIR as an absolute
// path: a `git` run in another folder would read the pushing tree instead, and a tree of another repository passed for
// the factory (the end-to-end trial, 5 December 2026). Each folder is read on its own.
const REPOSITORY_VARIABLES = ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR', 'GIT_OBJECT_DIRECTORY', 'GIT_ALTERNATE_OBJECT_DIRECTORIES', 'GIT_PREFIX', 'GIT_NAMESPACE', 'GIT_CEILING_DIRECTORIES'];
const ownFolder = () => Object.fromEntries(Object.entries(process.env).filter(([key]) => !REPOSITORY_VARIABLES.includes(key)));

const gitLine = (args, cwd) => {
  const out = spawnSync('git', args, { cwd, encoding: 'utf8', windowsHide: true, env: ownFolder() });
  return out.status === 0 ? out.stdout.trim() || null : null;
};

// The scopes that are this clone's own configuration: `.git/config`, or a worktree's `config.worktree`.
const CLONE_SCOPES = ['local', 'worktree'];

// A workstation setting, with the scope it comes from. `--show-scope` needs Git 2.26: an older Git refuses it, and a
// value it cannot place is `unreadable`, never taken for the clone's. A failed read once gave "nothing declared", which
// refuses nothing and opened the push to the main branch (the Lead's review, 5 December 2026).
function scopedSetting(key, root, git) {
  const out = git(['config', '--show-scope', '--get', `warden.${key}`], root);
  if (out !== null) {
    const [scope, ...value] = out.split('\t');
    return { scope, value: value.join('\t').trim() || null };
  }
  const value = git(['config', '--get', `warden.${key}`], root);
  return { scope: value ? 'unreadable' : null, value };
}

// The push slot of a tree, read from its clone only: `warden.slot` set in the clone, or the work folder of its main
// root, as slot.mjs finds it. `unreadable`: a slot is set, and Git cannot say where.
function cloneSlot(tree, git) {
  const { scope, value } = scopedSetting('slot', tree, git);
  if (scope === 'unreadable') return { slot: null, unreadable: true };
  if (value && CLONE_SCOPES.includes(scope)) return { slot: value, unreadable: false };
  const common = git(['rev-parse', '--path-format=absolute', '--git-common-dir'], tree);
  if (!common) return { slot: null, unreadable: false };
  let factory = FACTORY_DEFAULTS;
  try {
    factory = readFactory(tree);
  } catch {
    // An unreadable configuration in the other tree: its default work folder still says where its slot would be.
  }
  const { slot, work_dir: work } = factory;
  return { slot: existsSync(join(dirname(common), work)) ? join(dirname(common), work, slot.name) : null, unreadable: false };
}

// The factory tree the workstation declares (`git config warden.factory`), taken only when it is the project's own:
// written in this clone's configuration, an existing folder, the top of a tree, and a tree of the same clone or a
// separate clone that shares this clone's push slot. A global value, or one naming another repository, was taken as it
// was (5 December 2026, a question from the Praxis team on Cortex V2): such a value now names no factory, and what only
// the factory may do is refused in every tree. `declared` is the raw value; `tree` is null unless the declaration holds;
// `refused` says why it does not: `unreadable_scope`, `not_local`, `missing`, `not_a_tree` or `other_project`.
// `git` runs one Git command in a folder and gives its output, or null: a guard replaces it to play an older Git.
export function factoryDeclaration(root = ROOT, { git = gitLine } = {}) {
  const { scope, value: declared } = scopedSetting('factory', root, git);
  if (!declared) return { declared: null, tree: null, refused: null };
  const path = resolve(root, declared);
  const refuse = (refused) => ({ declared, tree: null, refused });
  if (scope === 'unreadable') return refuse('unreadable_scope');
  if (!CLONE_SCOPES.includes(scope)) return refuse('not_local');
  if (!existsSync(path)) return refuse('missing');
  const top = git(['rev-parse', '--show-toplevel'], path);
  if (!top || !sameTree(top, path)) return refuse('not_a_tree');
  const common = (tree) => git(['rev-parse', '--path-format=absolute', '--git-common-dir'], tree);
  const [here, there] = [common(root), common(path)];
  if (here && there && sameTree(here, there)) return { declared, tree: path, refused: null };
  const [slotHere, slotThere] = [cloneSlot(root, git), cloneSlot(path, git)];
  if (slotHere.unreadable || slotThere.unreadable) return refuse('unreadable_scope');
  if (slotHere.slot && slotThere.slot && sameTree(slotHere.slot, slotThere.slot)) return { declared, tree: path, refused: null };
  return refuse('other_project');
}

// The legitimate factory tree, or null: none declared, or a declaration refused (factoryDeclaration).
export const factoryTree = (root = ROOT) => factoryDeclaration(root).tree;

// What a refused declaration says, with the gesture that repairs it.
export const misdeclaredText = (d) => t('factory.misdeclared', { declared: d.declared, cause: t(`factory.refused.${d.refused}`) });

// A project command as the configuration gives it: an array, program first. `node` is the running Node. On Windows,
// pnpm, npm or npx are .cmd scripts: they go through the shell, with their arguments quoted.
export function stationCommand(command) {
  const [program, ...args] = command;
  if (program === 'node') return { program: process.execPath, args, shell: false };
  if (process.platform !== 'win32' || /^(git|cargo|rustc)(\.exe)?$/i.test(program)) return { program, args, shell: false };
  const quote = (word) => (/^[\w@%+=:,./\\-]+$/.test(word) ? word : `"${word.replaceAll('"', '\\"')}"`);
  return { program: [program, ...args].map(quote).join(' '), args: [], shell: true };
}

// A step launched from a test runner does not inherit its context: a `node --test` that receives it skips every file
// and reports success.
export function run(command, options = {}) {
  const { program, args, shell } = stationCommand(command);
  const { NODE_TEST_CONTEXT, ...env } = options.env ?? process.env;
  void NODE_TEST_CONTEXT;
  return spawnSync(program, args, { windowsHide: true, shell, ...options, env });
}

// A command run to its end, its output printed live, kept, and written to `log` when given: the class of a failure is
// read from it. Returns `{ status, signal, missing, text }`; `missing` when the program could not start at all.
export function runCaptured(command, { cwd = ROOT, log = null, input = null, env = process.env, quiet = false } = {}) {
  const { program, args, shell } = stationCommand(command);
  const { NODE_TEST_CONTEXT, ...childEnv } = env;
  void NODE_TEST_CONTEXT;
  return new Promise((done) => {
    let text = '';
    const child = spawn(program, args, { cwd, env: childEnv, shell, windowsHide: true, stdio: [input === null ? 'ignore' : 'pipe', 'pipe', 'pipe'] });
    const keep = (stream) => (chunk) => {
      if (!quiet) stream.write(chunk);
      if (log) appendFileSync(log, chunk);
      if (text.length < 1 << 23) text += chunk.toString('utf8');
    };
    child.stdout.on('data', keep(process.stdout));
    child.stderr.on('data', keep(process.stderr));
    if (input !== null) child.stdin.end(input);
    child.on('error', (error) => done({ status: null, signal: null, missing: error.code === 'ENOENT', text: `${text}\n${error.message}` }));
    child.on('close', (status, signal) => done({ status, signal, missing: false, text }));
  });
}
