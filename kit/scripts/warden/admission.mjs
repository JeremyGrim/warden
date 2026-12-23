// The project's admission of a deposit (docs/admission.md): an optional command, `train.admission` in
// config/factory.json, that the train asks once per ready deposit, after finding its commits and before choosing its
// batch. Warden knows nothing of what the project checks there (a task tracker, a review, a ticket); it only reads the
// exit code.
//
//   0                                        admitted: the deposit may join the batch
//   1                                        refused for this train: the cause is the first non-empty line it prints
//   any other code, no answer in time,       no answer: the deposit waits for the next train, refused by nobody, and
//   a program that cannot be found           the incident is said in the train log and in the dock
//
// A configured admission never lets a deposit go up without a 0. Its answer lives in `<deposit>.admission.json`, next
// to the deposit (dock.mjs), and holds for one train only: the same commit is asked again at the next one. It is never
// a refusal file, which holds as long as the deposit names its commit.
//
// What the kit itself writes is admitted by its content, without asking: a `config-<name>.txt` whose commits only
// change config/<name>.json, a file that passes its schema; a `kit.txt` whose commits only change scripts/warden/, a
// folder that matches its kit.json. A deposit with such a name and any other content is asked like the others. The
// factory's own branch (`--with`) is never asked.

import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { delimiter, isAbsolute, join, resolve } from 'node:path';

import { stationCommand } from './config.mjs';
import { admissionPath } from './dock.mjs';
import { fingerprint, MANIFEST } from './kit.mjs';
import { t } from './messages.mjs';
import { checkConfig, CONFIG_FILES } from './schema.mjs';

export const ADMISSION_TIMEOUT_SECONDS = 30;
export const ADMISSION_STATES = ['admitted', 'refused', 'waiting'];
export const ADMISSION_EXEMPTIONS = ['config', 'kit'];
export const ADMISSION_EXIT_CODES = { admitted: 0, refused: 1 };
const OUTPUT_MAX = 64 * 1024;
const CAUSE_MAX = 300;
const KIT_FOLDER = 'scripts/warden/';

function gitRun(root, args, { input = null, buffer = false } = {}) {
  const out = spawnSync('git', args, { cwd: root, input, encoding: buffer ? 'buffer' : 'utf8', maxBuffer: 1 << 28, windowsHide: true });
  return out.status === 0 ? out.stdout : null;
}

// The files the deposit's commits change, each commit on its own: a file changed then put back still counts. Renames
// count as their two paths.
export function changedFiles(root, commits) {
  if (!commits?.length) return [];
  const out = gitRun(root, ['diff-tree', '--stdin', '-r', '--root', '--no-commit-id', '--name-only', '--no-renames'], { input: `${commits.join('\n')}\n` });
  return out === null ? null : [...new Set(out.split(/\r?\n/).filter(Boolean))];
}

// A configuration change as change.mjs writes it: one file of config/, that passes its schema at the deposit's commit.
function configChange(root, deposit, files) {
  const named = /^config-([a-z]+)\.txt$/.exec(deposit.name);
  const file = named && `config/${named[1]}.json`;
  if (!file || CONFIG_FILES[file] !== named[1] || !files.every((f) => f === file)) return false;
  const text = gitRun(root, ['show', `${deposit.tip}:${file}`]);
  return text !== null && !checkConfig(named[1], text).some((p) => p.level === 'error');
}

// A kit update as kit-update.mjs writes it: only scripts/warden/, whose files are exactly those its kit.json lists, with
// their fingerprints, at the deposit's commit.
function kitUpdate(root, deposit, files) {
  if (deposit.name !== 'kit.txt' || !files.every((f) => f.startsWith(KIT_FOLDER))) return false;
  let manifest;
  try {
    manifest = JSON.parse(gitRun(root, ['show', `${deposit.tip}:${KIT_FOLDER}${MANIFEST}`]) ?? '');
  } catch {
    return false;
  }
  const expected = manifest?.files;
  if (typeof manifest?.version !== 'string' || !expected || typeof expected !== 'object') return false;
  const listed = gitRun(root, ['ls-tree', '-r', '--name-only', deposit.tip, '--', KIT_FOLDER]);
  if (listed === null) return false;
  const present = listed.split(/\r?\n/).filter(Boolean).map((p) => p.slice(KIT_FOLDER.length)).filter((n) => n !== MANIFEST);
  if (present.some((name) => name.includes('/')) || present.length !== Object.keys(expected).length) return false;
  return present.every((name) => {
    const content = gitRun(root, ['show', `${deposit.tip}:${KIT_FOLDER}${name}`], { buffer: true });
    return content !== null && expected[name] === fingerprint(content);
  });
}

// `config` or `kit` when the deposit is what the kit writes, by its content; null otherwise. `tip` and `commits` are
// what the train found for it.
export function exemption(root, deposit) {
  const files = changedFiles(root, deposit.commits);
  if (!files?.length) return null;
  if (configChange(root, deposit, files)) return 'config';
  if (kitUpdate(root, deposit, files)) return 'kit';
  return null;
}

// What the command receives on its standard input.
export const admissionRequest = (deposit, base) => ({
  deposit: deposit.name, tree: deposit.tree, branch: deposit.branch, commit: deposit.tip, base, tasks: deposit.tasks ?? [], fields: deposit.fields ?? {},
});

const pathVariable = (env) => env[Object.keys(env).find((k) => k.toUpperCase() === 'PATH') ?? 'PATH'] ?? '';
const isFile = (path) => {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
};

// Whether a program can be started. On Windows a program goes through the shell (config.mjs, stationCommand), and a
// shell that does not find it ends with code 1: without this look, a missing program would read as a refusal.
export function programFound(program, { cwd, env = process.env, platform = process.platform } = {}) {
  if (program === 'node') return true;
  const extensions = platform === 'win32' ? ['', ...(env.PATHEXT ?? '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean)] : [''];
  const found = (base) => extensions.some((ext) => isFile(`${base}${ext}`));
  if (isAbsolute(program) || /[\\/]/.test(program)) return found(resolve(cwd, program));
  const folders = pathVariable(env).split(platform === 'win32' ? ';' : delimiter).filter(Boolean);
  return (platform === 'win32' ? [cwd, ...folders] : folders).some((folder) => found(join(folder, program)));
}

// The process and what it started, stopped together.
function stopTree(child) {
  try {
    if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
    else process.kill(-child.pid, 'SIGKILL');
  } catch {
    child.kill('SIGKILL');
  }
}

// One question to the command. Returns `{ state, cause, detail, output }`: `admitted`, `refused` with its cause, or
// `waiting` with what went wrong (`detail`). `output` is what it printed, for the train log.
export function askAdmission(admission, request, { cwd, env = process.env } = {}) {
  const command = admission.command;
  const seconds = admission.timeout_seconds ?? ADMISSION_TIMEOUT_SECONDS;
  if (!programFound(command[0], { cwd, env })) return Promise.resolve({ state: 'waiting', cause: null, detail: t('admission.missing', { program: command[0] }), output: '' });
  const { program, args, shell } = stationCommand(command);
  const { NODE_TEST_CONTEXT, ...childEnv } = env;
  void NODE_TEST_CONTEXT;
  return new Promise((done) => {
    let stdout = '';
    let stderr = '';
    let over = false;
    const finish = (answer) => {
      if (over) return;
      over = true;
      clearTimeout(timer);
      done({ ...answer, output: `${stdout}${stderr}` });
    };
    const child = spawn(program, args, { cwd, env: childEnv, shell, windowsHide: true, detached: process.platform !== 'win32', stdio: ['pipe', 'pipe', 'pipe'] });
    const timer = setTimeout(() => {
      stopTree(child);
      child.stdout.destroy();
      child.stderr.destroy();
      child.unref();
      finish({ state: 'waiting', cause: null, detail: t('admission.timeout', { seconds }) });
    }, seconds * 1000);
    child.stdout.on('data', (chunk) => {
      if (stdout.length < OUTPUT_MAX) stdout += chunk.toString('utf8');
    });
    child.stderr.on('data', (chunk) => {
      if (stderr.length < OUTPUT_MAX) stderr += chunk.toString('utf8');
    });
    // A command that answers without reading its input closes it early: that says nothing of the answer.
    child.stdin.on('error', () => {});
    child.stdin.end(`${JSON.stringify(request)}\n`);
    child.on('error', (error) => finish({ state: 'waiting', cause: null, detail: error.code === 'ENOENT' ? t('admission.missing', { program: command[0] }) : error.message }));
    child.on('close', (code, signal) => {
      if (code === 0) return finish({ state: 'admitted', cause: null, detail: null });
      if (code === 1) {
        const first = (text) => text.split(/\r?\n/).map((l) => l.trim()).find(Boolean) ?? null;
        const cause = first(stdout) ?? t('admission.no_cause', { detail: first(stderr) ?? '-' });
        return finish({ state: 'refused', cause: cause.slice(0, CAUSE_MAX), detail: null });
      }
      return finish({ state: 'waiting', cause: null, detail: signal ? t('admission.signal', { signal }) : t('admission.code', { code }) });
    });
  });
}

// The answers kept for the deposits named, and only those: the others left the dock, or the admission is gone.
export function pruneAdmissions(dock, keep = []) {
  if (!existsSync(dock)) return;
  const names = new Set(keep.map((name) => admissionPath(dock, name)));
  for (const file of readdirSync(dock).filter((f) => f.endsWith('.admission.json'))) {
    const path = join(dock, file);
    if (!names.has(path)) rmSync(path, { force: true });
  }
}

// The admission of the train's candidates: those admitted, in order, and those held with their record. With no
// admission configured, every candidate is admitted and nothing is asked or written. `write` is false for a dry run.
export async function admitDeposits(candidates, { admission, dock, root, base, say, log = null, train = null, write = true, now = () => new Date().toISOString() }) {
  if (!admission) return { admitted: candidates, held: [] };
  const admitted = [];
  const held = [];
  for (const deposit of candidates) {
    if (deposit.own) {
      admitted.push(deposit);
      continue;
    }
    const exempt = exemption(root, deposit);
    const answer = exempt ? { state: 'admitted', cause: null, detail: null, output: '' } : await askAdmission(admission, admissionRequest(deposit, base), { cwd: root });
    if (log && answer.output) appendFileSync(log, answer.output.endsWith('\n') ? answer.output : `${answer.output}\n`);
    if (exempt) say(t('train.admission_exempt', { branch: deposit.branch, kind: t(`admission.exempt.${exempt}`) }));
    else if (answer.state === 'refused') say(t('train.admission_refused', { branch: deposit.branch, cause: answer.cause }));
    else if (answer.state === 'waiting') say(t('train.admission_waiting', { branch: deposit.branch, detail: answer.detail }));
    const record = { state: answer.state, commit: deposit.tip, base, cause: answer.cause, detail: answer.detail, exempt, at: now(), train, log };
    if (write) writeFileSync(admissionPath(dock, deposit.name), `${JSON.stringify(record, null, 2)}\n`);
    if (answer.state === 'admitted') admitted.push(deposit);
    else held.push({ deposit, record });
  }
  return { admitted, held };
}
