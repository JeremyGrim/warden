// First: no git of this test inherits the repository that launches it (git-env.mjs).
import './git-env.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';

import { admitDeposits, askAdmission, exemption, programFound, pruneAdmissions } from './admission.mjs';
import { FACTORY_DEFAULTS } from './config.mjs';
import { admissionHeld, admissionPath, admissionRests, isRefused, readDeposit, readDock, readyDeposits, refusalPath } from './dock.mjs';
import { fingerprint } from './kit.mjs';
import { checkConfig } from './schema.mjs';

// The project's admission in a throwaway repository: a command that answers as `answers.json` says for each deposit, and
// writes down every question it receives in `calls.jsonl`.
const PROGRAM = [
  "import { appendFileSync, readFileSync } from 'node:fs';",
  "const request = JSON.parse(readFileSync(0, 'utf8'));",
  "appendFileSync(process.argv[2], `${JSON.stringify(request)}\\n`);",
  "const answer = JSON.parse(readFileSync(process.argv[3], 'utf8'))[request.deposit] ?? { code: 0 };",
  'if (answer.out) process.stdout.write(answer.out);',
  'if (answer.err) process.stderr.write(answer.err);',
  'if (answer.hang) setTimeout(() => {}, 60000);',
  'else process.exitCode = answer.code;',
  '',
].join('\n');

function world(t) {
  const tray = mkdtempSync(join(tmpdir(), 'admission-'));
  t.after(() => rmSync(tray, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 }));
  const root = join(tray, 'project');
  const dock = join(tray, 'dock');
  mkdirSync(root);
  mkdirSync(dock);
  const git = (...args) => {
    const out = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
    assert.equal(out.status, 0, `git ${args.join(' ')}: ${out.stderr}`);
    return out.stdout.trim();
  };
  git('init', '--quiet', '-b', 'main');
  for (const [key, value] of [['user.name', 'trial'], ['user.email', 'trial@example.test'], ['commit.gpgsign', 'false']]) git('config', key, value);
  const write = (files) => {
    for (const [path, content] of Object.entries(files)) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), content);
    }
  };
  const kit = (files) => ({
    ...files,
    'scripts/warden/kit.json': `${JSON.stringify({ name: 'warden', version: '1.0.0', files: Object.fromEntries(Object.entries(files).map(([p, c]) => [p.slice('scripts/warden/'.length), fingerprint(c)])) }, null, 2)}\n`,
  });
  write({ 'config/factory.json': '{}\n', 'src/app.mjs': 'export const app = 1;\n', ...kit({ 'scripts/warden/a.mjs': 'export const a = 1;\n' }) });
  git('add', '-A');
  git('commit', '--quiet', '-m', 'base');
  const base = git('rev-parse', 'HEAD');
  // A deposit as the train finds it: its branch from the base, its tip and its commits.
  let made = 0;
  const deposit = (name, files, extra = {}) => {
    made += 1;
    const branch = `b${made}-${name.replace(/\W+/g, '-')}`;
    git('checkout', '--quiet', '-b', branch, base);
    write(files);
    git('add', '-A');
    git('commit', '--quiet', '-m', name);
    const tip = git('rev-parse', 'HEAD');
    git('checkout', '--quiet', 'main');
    return { name, tree: root, branch, tip, commits: git('rev-list', '--reverse', `${base}..${tip}`).split('\n'), tasks: ['T-1'], fields: { tree: root, branch, praxis_work: 'W-7' }, ...extra };
  };
  const calls = join(tray, 'calls.jsonl');
  const answersFile = join(tray, 'answers.json');
  writeFileSync(join(tray, 'admit.mjs'), PROGRAM);
  const answer = (answers) => writeFileSync(answersFile, JSON.stringify(answers));
  answer({});
  const admission = (more = {}) => ({ command: ['node', join(tray, 'admit.mjs'), calls, answersFile], timeout_seconds: 10, ...more });
  const asked = () => (existsSync(calls) ? readFileSync(calls, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
  const lines = [];
  const admit = (candidates, options = {}) => admitDeposits(candidates, { admission: admission(), dock, root, base, say: (l) => lines.push(l), train: 'T', ...options });
  return { tray, root, dock, base, deposit, kit, answer, admission, asked, admit, lines };
}

const stateOf = (dock, name) => JSON.parse(readFileSync(admissionPath(dock, name), 'utf8'));
const dockFile = (dock, d) => writeFileSync(join(dock, d.name), `tree = ${d.tree}\nbranch = ${d.branch}\ncommit = ${d.tip}\n`);

test('admitted: the deposit joins the batch, and the command receives its deposit, commit, base, tasks and raw fields', async (t) => {
  const w = world(t);
  const d = w.deposit('agent-a.txt', { 'src/a.mjs': 'export const a = 2;\n' });
  const { admitted, held } = await w.admit([d]);
  assert.deepEqual(admitted.map((x) => x.name), ['agent-a.txt']);
  assert.equal(held.length, 0);
  assert.deepEqual(w.asked(), [{ deposit: 'agent-a.txt', tree: w.root, branch: d.branch, commit: d.tip, base: w.base, tasks: ['T-1'], fields: d.fields }]);
  assert.equal(stateOf(w.dock, 'agent-a.txt').state, 'admitted');
});

test('refused: set aside for this train with its cause, never as a refusal; the same commit is asked again and admitted at the next train', async (t) => {
  const w = world(t);
  const d = w.deposit('agent-b.txt', { 'src/b.mjs': 'export const b = 2;\n' });
  dockFile(w.dock, d);
  w.answer({ 'agent-b.txt': { code: 1, out: '\n  PRX-12: the task is not closed  \nmore detail\n' } });
  const first = await w.admit([d]);
  assert.equal(first.admitted.length, 0);
  assert.equal(first.held[0].record.state, 'refused');
  assert.equal(first.held[0].record.cause, 'PRX-12: the task is not closed');
  const [read] = readDock(w.dock);
  assert.equal(existsSync(refusalPath(w.dock, 'agent-b.txt')), false, 'no refusal file');
  assert.equal(isRefused(read), false, 'the deposit stays ready');
  assert.equal(readyDeposits([read]).length, 1);
  assert.equal(admissionHeld(read).cause, 'PRX-12: the task is not closed');
  assert.ok(w.lines.some((l) => l.includes('refused by the admission: PRX-12')));
  w.answer({});
  const second = await w.admit([d]);
  assert.deepEqual(second.admitted.map((x) => x.name), ['agent-b.txt']);
  assert.deepEqual(w.asked().map((c) => c.commit), [d.tip, d.tip], 'the same commit, asked twice');
  assert.equal(admissionHeld(readDock(w.dock)[0]), null);
});

test('no admission configured: nothing is asked, nothing is written, every candidate goes on as in 0.4.13', async (t) => {
  const w = world(t);
  const d = w.deposit('agent-c.txt', { 'src/c.mjs': 'export const c = 2;\n' });
  writeFileSync(admissionPath(w.dock, 'gone.txt'), '{}');
  const candidates = [d];
  const { admitted, held } = await w.admit(candidates, { admission: null });
  assert.equal(admitted, candidates);
  assert.equal(held.length, 0);
  assert.deepEqual(w.asked(), []);
  assert.equal(existsSync(admissionPath(w.dock, 'agent-c.txt')), false);
  pruneAdmissions(w.dock, []);
  assert.equal(existsSync(admissionPath(w.dock, 'gone.txt')), false, 'an answer that no longer applies is removed by the train');
  assert.equal(FACTORY_DEFAULTS.train.admission, null);
  assert.deepEqual(checkConfig('factory', JSON.stringify({ train: { max_batch: 4 } })), []);
});

test('no answer: a broken admission (code 2) holds its deposit only, refused by nobody; the others go on', async (t) => {
  const w = world(t);
  const ok = w.deposit('agent-d.txt', { 'src/d.mjs': 'export const d = 2;\n' });
  const broken = w.deposit('agent-e.txt', { 'src/e.mjs': 'export const e = 2;\n' });
  w.answer({ 'agent-e.txt': { code: 2, err: 'tracker unreachable\n' } });
  const { admitted, held } = await w.admit([broken, ok]);
  assert.deepEqual(admitted.map((x) => x.name), ['agent-d.txt']);
  assert.equal(held[0].record.state, 'waiting');
  assert.equal(held[0].record.detail, 'exit code 2');
  assert.equal(existsSync(refusalPath(w.dock, 'agent-e.txt')), false);
  assert.ok(w.lines.some((l) => l.includes('did not answer (exit code 2)') && l.includes('Nobody is refused')));
});

test('no answer: past its time, the admission is stopped and its deposit waits', async (t) => {
  const w = world(t);
  const slow = w.deposit('agent-f.txt', { 'src/f.mjs': 'export const f = 2;\n' });
  const ok = w.deposit('agent-g.txt', { 'src/g.mjs': 'export const g = 2;\n' });
  w.answer({ 'agent-f.txt': { hang: true } });
  const began = Date.now();
  const { admitted, held } = await w.admit([slow, ok], { admission: w.admission({ timeout_seconds: 1 }) });
  assert.ok(Date.now() - began < 15000, 'the train does not wait for it');
  assert.deepEqual(admitted.map((x) => x.name), ['agent-g.txt']);
  assert.equal(held[0].record.state, 'waiting');
  assert.equal(held[0].record.detail, 'no answer within 1 s');
});

test('no answer: a program that cannot be found holds every deposit it would answer, refused by nobody', async (t) => {
  const w = world(t);
  const d = w.deposit('agent-h.txt', { 'src/h.mjs': 'export const h = 2;\n' });
  const { admitted, held } = await w.admit([d], { admission: { command: ['warden-no-such-admission-program'] } });
  assert.equal(admitted.length, 0);
  assert.equal(held[0].record.state, 'waiting');
  assert.equal(held[0].record.detail, 'program not found: warden-no-such-admission-program');
});

test('a program is looked for as the shell would, with the Windows extensions', (t) => {
  const tray = mkdtempSync(join(tmpdir(), 'admission-path-'));
  t.after(() => rmSync(tray, { recursive: true, force: true }));
  writeFileSync(join(tray, 'tool.cmd'), '@echo off\n');
  writeFileSync(join(tray, 'plain'), '');
  const env = { Path: tray, PATHEXT: '.EXE;.CMD' };
  assert.equal(programFound('tool', { cwd: tmpdir(), env, platform: 'win32' }), true);
  assert.equal(programFound('missing', { cwd: tmpdir(), env, platform: 'win32' }), false);
  assert.equal(programFound('tool', { cwd: tmpdir(), env: { PATH: tray }, platform: 'linux' }), false);
  assert.equal(programFound('plain', { cwd: tmpdir(), env: { PATH: tray }, platform: 'linux' }), true);
  assert.equal(programFound(join(tray, 'plain'), { cwd: tmpdir(), env: {}, platform: 'linux' }), true);
  assert.equal(programFound('node', { cwd: tmpdir(), env: {} }), true);
});

test('a refusal with no cause on its output is still a refusal, with what the program said elsewhere', async (t) => {
  const w = world(t);
  const answer = await askAdmission(w.admission(), { deposit: 'x.txt' }, { cwd: w.root });
  assert.equal(answer.state, 'admitted');
  w.answer({ 'x.txt': { code: 1, err: 'Error: Cannot find module\n' } });
  const refused = await askAdmission(w.admission(), { deposit: 'x.txt' }, { cwd: w.root });
  assert.equal(refused.state, 'refused');
  assert.equal(refused.cause, 'refused with no cause on its output (Error: Cannot find module)');
});

test('a configuration change and a kit update as the kit writes them are admitted by their content, without asking', async (t) => {
  const w = world(t);
  const config = w.deposit('config-factory.txt', { 'config/factory.json': `${JSON.stringify({ train: { max_batch: 2 } })}\n` });
  const kit = w.deposit('kit.txt', w.kit({ 'scripts/warden/a.mjs': 'export const a = 2;\n', 'scripts/warden/b.mjs': 'export const b = 1;\n' }));
  assert.equal(exemption(w.root, config), 'config');
  assert.equal(exemption(w.root, kit), 'kit');
  const { admitted } = await w.admit([config, kit]);
  assert.deepEqual(admitted.map((x) => x.name), ['config-factory.txt', 'kit.txt']);
  assert.deepEqual(w.asked(), [], 'the admission is not asked');
  assert.equal(stateOf(w.dock, 'kit.txt').exempt, 'kit');
  assert.ok(w.lines.some((l) => l.includes('a kit update, checked by its content')));
});

test('a deposit named like the kit, with other content, is asked like the others', async (t) => {
  const w = world(t);
  const fakes = [
    w.deposit('kit.txt', { 'scripts/warden/a.mjs': 'export const a = "edited";\n' }),
    w.deposit('config-factory.txt', { 'config/factory.json': '{"train":{}}\n', 'src/extra.mjs': 'export const x = 1;\n' }),
    w.deposit('config-rules.txt', { 'config/factory.json': '{}\n\n' }),
    w.deposit('config-factory.txt', { 'config/factory.json': `${JSON.stringify({ train: { max_batch: 0 } })}\n` }),
    w.deposit('config-other.txt', { 'config/other.json': '{}\n' }),
  ];
  for (const d of fakes) assert.equal(exemption(w.root, d), null, `${d.name} on ${d.branch}`);
  const kitAndSource = w.deposit('kit.txt', { ...w.kit({ 'scripts/warden/a.mjs': 'export const a = 3;\n' }), 'src/app.mjs': 'export const app = 2;\n' });
  assert.equal(exemption(w.root, kitAndSource), null);
  w.answer({ 'kit.txt': { code: 1, out: 'not a kit update\n' } });
  const { admitted, held } = await w.admit([fakes[0]]);
  assert.equal(admitted.length, 0);
  assert.equal(held[0].record.cause, 'not a kit update');
  assert.deepEqual(w.asked().map((c) => c.deposit), ['kit.txt']);
});

test('the factory own branch (--with) is never asked', async (t) => {
  const w = world(t);
  const own = w.deposit('factory.txt', { 'src/version.mjs': 'export const v = 2;\n' }, { own: true });
  w.answer({ 'factory.txt': { code: 1, out: 'never\n' } });
  const { admitted, held } = await w.admit([own]);
  assert.deepEqual(admitted, [own]);
  assert.equal(held.length, 0);
  assert.deepEqual(w.asked(), []);
  assert.equal(existsSync(admissionPath(w.dock, 'factory.txt')), false);
});

test('watch does not leave for a deposit the admission just held, and leaves again after retry_minutes or on a new commit', () => {
  const at = '2026-12-10T10:00:00.000Z';
  const now = Date.parse(at);
  const held = { commit: 'abcdef1234567', admission: { state: 'refused', commit: 'abcdef1234567', cause: 'no', at } };
  assert.equal(admissionRests(held, { now: now + 5 * 60000, retryMinutes: 10 }), true);
  assert.equal(admissionRests(held, { now: now + 11 * 60000, retryMinutes: 10 }), false);
  assert.equal(admissionRests({ ...held, commit: '1234567abcdef' }, { now, retryMinutes: 10 }), false, 'a new commit');
  assert.equal(admissionRests({ ...held, admission: { ...held.admission, state: 'admitted' } }, { now, retryMinutes: 10 }), false);
});

test('a deposit keeps every field, those the kit does not read included', () => {
  const d = readDeposit('a.txt', 'tree = /t\nbranch = b\npraxis_work = 01M9-W\nX_Extra2 = yes\n# note = no\n');
  assert.deepEqual(d.fields, { tree: '/t', branch: 'b', praxis_work: '01M9-W', x_extra2: 'yes' });
  assert.equal(d.admission, null);
});

test('the admission key has the shape of a command and a time in seconds', () => {
  const errors = (admission) => checkConfig('factory', JSON.stringify({ train: { admission } })).filter((p) => p.level === 'error').map((p) => p.path);
  assert.deepEqual(errors(null), []);
  assert.deepEqual(errors({ command: ['praxis-warden-admission'], timeout_seconds: 30 }), []);
  assert.deepEqual(errors({ command: ['node', 'x.mjs'] }), []);
  assert.deepEqual(errors({ timeout_seconds: 30 }), ['train.admission.command']);
  assert.deepEqual(errors({ command: 'praxis-warden-admission', timeout_seconds: 0 }), ['train.admission.command', 'train.admission.timeout_seconds']);
});
