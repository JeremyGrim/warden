// First: no git of this test inherits the repository that launches it (git-env.mjs).
import './git-env.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { factoryDeclaration, factoryTree, misdeclaredText } from './config.mjs';
import { collectStatus, formatStatus } from './status.mjs';
import { mainPushRefusal } from './verify.mjs';

function repo(t) {
  const root = mkdtempSync(join(tmpdir(), 'status-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const git = (...args) => spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  git('init', '--quiet', '-b', 'main');
  return { root, git };
}

test('the status reads the tree, the dock and the role instead of guessing them', (t) => {
  const { root, git } = repo(t);
  mkdirSync(join(root, '.work', 'train-ready'), { recursive: true });
  writeFileSync(join(root, '.work', 'train-ready', 'agent-a.txt'), 'tree = /x\nbranch = a\ntasks = T1\n');
  writeFileSync(join(root, '.work', 'train-ready', 'agent-b.txt'), 'tree = /y\nbranch = b\nrefused = conflict\n');
  writeFileSync(join(root, 'AGENTS.md'), 'rules\n');

  let s = collectStatus({ root, agent: 'agent-b' });
  assert.equal(s.kit, null);
  assert.equal(s.hooks_active, false);
  assert.equal(s.rules_source, 'AGENTS.md');
  assert.equal(s.role, 'unset', 'no factory declared');
  assert.equal(s.main_tree, true);
  assert.deepEqual(s.dock.ready.map((d) => d.branch), ['a']);
  assert.deepEqual(s.dock.refused.map((d) => d.branch), ['b']);
  assert.deepEqual(s.mine.map((d) => d.refused), ['conflict'], 'the agent sees its own refusal');
  assert.equal(s.slot.holder, null);

  git('config', 'warden.factory', root);
  git('config', 'core.hooksPath', '.githooks');
  s = collectStatus({ root });
  assert.equal(s.role, 'factory');
  assert.equal(s.hooks_active, true);
  git('config', 'warden.factory', join(root, '..', 'elsewhere'));
  s = collectStatus({ root });
  assert.equal(s.role, 'misdeclared', 'a folder that does not exist names no factory');
  assert.equal(s.factory_refused, 'missing');
});

test('the text says each point on one line, and warns when the hooks are off', () => {
  const lines = formatStatus({
    kit: { name: 'warden', version: '0.4.1' }, hooks_active: false, rules_source: 'AGENTS.md', role: 'agent', branch: 'feature', main_branch: 'main', clean: true,
    slot: { folder: '/s', holder: null }, dock: { ready: [], refused: [] }, mine: [{ name: 'me.txt', branch: 'feature', refused: 'conflict' }], task_tool: null, shared_build_cache: [],
  });
  assert.match(lines.join('\n'), /Kit: warden 0.4.1/);
  assert.match(lines.join('\n'), /Role: agent/);
  assert.match(lines.join('\n'), /me\.txt: feature — refused: conflict/);
  assert.match(lines.at(-1), /git config core\.hooksPath \.githooks/);
});

// The factory is a tree of this project, declared in this clone: a global value, or a tree of another repository, was
// taken as it was (5 December 2026). Such a declaration is refused, said, and opens nothing.
function committed(t, prefix = 'factory-') {
  const tray = mkdtempSync(join(tmpdir(), prefix));
  t.after(() => rmSync(tray, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 }));
  const at = (cwd) => (...args) => spawnSync('git', args, { cwd, encoding: 'utf8' });
  const root = join(tray, 'project');
  mkdirSync(join(root, '.work'), { recursive: true });
  const git = at(root);
  git('init', '--quiet', '-b', 'main');
  for (const [key, value] of [['user.name', 'trial'], ['user.email', 'trial@example.test'], ['commit.gpgsign', 'false']]) git('config', key, value);
  writeFileSync(join(root, 'README.md'), 'trial\n');
  git('add', 'README.md');
  git('commit', '--quiet', '-m', 'first');
  return { tray, root, git, at };
}

const role = (root) => {
  const s = collectStatus({ root });
  return { role: s.role, tree: s.factory_tree, declared: s.factory_declared, refused: s.factory_refused };
};

test('a factory is recognised only in a tree of the same project, declared in the clone', (t) => {
  const { tray, root, git, at } = committed(t);
  // (a) Nothing declared: no role, nothing refused.
  assert.deepEqual(role(root), { role: 'unset', tree: null, declared: null, refused: null });
  assert.equal(mainPushRefusal({ toMain: { remoteRef: 'refs/heads/main' }, factoryTree: null, root, branch: 'main' }), null, 'before any declaration, nothing is refused');
  // (b) The tree itself, declared in the clone.
  git('config', 'warden.factory', root);
  assert.deepEqual(role(root), { role: 'factory', tree: root, declared: root, refused: null });
  // (c) Another worktree of the same clone: the factory there, an agent here.
  const other = join(tray, 'factory-tree');
  git('worktree', 'add', '--quiet', '--detach', other);
  git('config', 'warden.factory', other);
  assert.equal(role(root).role, 'agent');
  assert.equal(role(other).role, 'factory');
  // (d) A tree of another repository.
  const foreign = join(tray, 'foreign');
  mkdirSync(join(foreign, '.work'), { recursive: true });
  at(foreign)('init', '--quiet', '-b', 'main');
  git('config', 'warden.factory', foreign);
  assert.deepEqual(role(root), { role: 'misdeclared', tree: null, declared: foreign, refused: 'other_project' });
  assert.match(misdeclaredText(factoryDeclaration(root)), /another repository.*git config warden\.factory/);
  // (g) A folder that does not exist, and one that is not the top of a tree.
  git('config', 'warden.factory', join(tray, 'gone'));
  assert.equal(role(root).refused, 'missing');
  mkdirSync(join(root, 'sub'));
  git('config', 'warden.factory', join(root, 'sub'));
  assert.equal(role(root).refused, 'not_a_tree');
  assert.equal(factoryTree(root), null, 'a refused declaration names no tree');
});

test('a factory declared only in the global configuration is refused, the clone value wins', (t) => {
  const { tray, root, git } = committed(t);
  // A global configuration of its own: the throwaway one of git-env.mjs can be shared with guards running alongside (the
  // trial gives them one), and a global factory there would refuse their pushes.
  const previous = process.env.GIT_CONFIG_GLOBAL;
  process.env.GIT_CONFIG_GLOBAL = join(tray, 'gitconfig');
  t.after(() => {
    if (previous === undefined) delete process.env.GIT_CONFIG_GLOBAL;
    else process.env.GIT_CONFIG_GLOBAL = previous;
  });
  // (e) The workstation's global configuration names this very tree: still not the clone's declaration.
  const written = root.replaceAll('\\', '/');
  writeFileSync(process.env.GIT_CONFIG_GLOBAL, `[warden]\n\tfactory = ${written}\n`);
  assert.deepEqual(role(root), { role: 'misdeclared', tree: null, declared: written, refused: 'not_local' });
  git('config', 'warden.factory', root);
  assert.equal(role(root).role, 'factory', 'declared in the clone, it holds');
});

// A Git older than 2.26 refuses `--show-scope`: the value it cannot place is refused, never read as "nothing declared",
// which would open the push to the main branch (the Lead's review, 5 December 2026).
test('a value whose scope Git cannot read is refused, and the push to main with it', (t) => {
  const { tray, root, git, at } = committed(t);
  const real = (args, cwd) => {
    const out = spawnSync('git', args, { cwd, encoding: 'utf8' });
    return out.status === 0 ? out.stdout.trim() || null : null;
  };
  const older = (args, cwd) => (args.includes('--show-scope') ? null : real(args, cwd));
  assert.deepEqual(factoryDeclaration(root, { git: older }), { declared: null, tree: null, refused: null }, 'nothing declared: still nothing refused');
  git('config', 'warden.factory', root);
  const d = factoryDeclaration(root, { git: older });
  assert.deepEqual(d, { declared: root, tree: null, refused: 'unreadable_scope' });
  const toMain = { remoteRef: 'refs/heads/main' };
  assert.match(mainPushRefusal({ toMain, factoryTree: d.tree, refused: misdeclaredText(d), root, branch: 'main' }) ?? '', /factory declaration is refused.*Git 2.26/);
  // A separate clone whose slot Git cannot place is refused the same way.
  const clone = join(tray, 'factory-clone');
  spawnSync('git', ['clone', '--quiet', root, clone], { encoding: 'utf8' });
  at(clone)('config', 'warden.slot', join(root, '.work', 'push-slot'));
  git('config', 'warden.factory', clone);
  assert.equal(factoryDeclaration(root).refused, null, 'with a Git that reads scopes, the clone holds');
  const slotUnplaced = (args, cwd) => (args.includes('--show-scope') && args.includes('warden.slot') ? null : real(args, cwd));
  assert.equal(factoryDeclaration(root, { git: slotUnplaced }).refused, 'unreadable_scope');
});

test('a separate clone is the factory when it shares the push slot, never otherwise', (t) => {
  const { tray, root, git, at } = committed(t);
  // (f) A separate clone of the project, which points to the same push slot.
  const clone = join(tray, 'factory-clone');
  spawnSync('git', ['clone', '--quiet', root, clone], { encoding: 'utf8' });
  git('config', 'warden.factory', clone);
  assert.deepEqual(role(root), { role: 'misdeclared', tree: null, declared: clone, refused: 'other_project' }, 'no shared slot: another repository');
  at(clone)('config', 'warden.slot', join(root, '.work', 'push-slot'));
  at(clone)('config', 'warden.factory', clone);
  assert.equal(role(root).role, 'agent');
  assert.equal(role(clone).role, 'factory');
});
