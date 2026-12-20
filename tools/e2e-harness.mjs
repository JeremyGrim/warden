// The harness of the end-to-end trial (e2e.mjs): its folders, its commands logged one by one, its checks and their
// report, and the gestures every scenario repeats: a blank project, the kit installed, a push, a train.

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const PLUGIN = JSON.parse(readFileSync(join(REPO, '.claude-plugin', 'plugin.json'), 'utf8'));
export const argv = process.argv.slice(2);
export const OUTPUT = resolve(argv.includes('--output') ? argv[argv.indexOf('--output') + 1] : mkdtempSync(join(tmpdir(), 'warden-e2e-')));
export const TRAY = mkdtempSync(join(tmpdir(), 'warden-e2e-projects-'));
const { NODE_TEST_CONTEXT, ...BASE_ENV } = process.env;
void NODE_TEST_CONTEXT;
// The workstation list the install and the session hook write (warden.projects) goes to a throwaway global
// configuration, which reads the real one through an include: the trial never lists its projects on the workstation.
export const WORKSTATION = join(TRAY, 'gitconfig-workstation');
export const REAL_GLOBAL = BASE_ENV.GIT_CONFIG_GLOBAL || join(homedir(), '.gitconfig');
writeFileSync(WORKSTATION, existsSync(REAL_GLOBAL) ? `[include]\n\tpath = ${REAL_GLOBAL.replaceAll('\\', '/')}\n` : '');
export const ENV = { ...BASE_ENV, WARDEN_LOCALE: 'en', GIT_CONFIG_GLOBAL: WORKSTATION, WARDEN_TEST_GLOBAL: WORKSTATION };
mkdirSync(join(OUTPUT, 'logs'), { recursive: true });

export const checks = [];
let count = 0;
let currentStep = '';

// `timeout`, in milliseconds, for a command that waits by design (`watch`): a trial never hangs on it.
export function run(program, args, cwd, timeout = undefined) {
  const shell = process.platform === 'win32' && ['pnpm', 'npm'].includes(program);
  const line = shell ? [program, ...args].join(' ') : program;
  const r = spawnSync(line, shell ? [] : args, { cwd, encoding: 'utf8', env: ENV, shell, windowsHide: true, maxBuffer: 1 << 28, timeout });
  count += 1;
  const text = `${r.stdout ?? ''}${r.stderr ?? ''}`;
  const log = `logs/${String(count).padStart(3, '0')}.txt`;
  writeFileSync(join(OUTPUT, log), `$ ${program} ${args.join(' ')}\n(in ${cwd})\n\n${text}\nexit: ${r.status}\n`);
  return { status: r.status, text, log };
}

export const git = (cwd, ...args) => run('git', args, cwd);
export const node = (cwd, ...args) => run(process.execPath, args, cwd);

export function check(name, ok, detail = '') {
  checks.push({ step: currentStep, check: name, ok: Boolean(ok), detail });
  console.log(`${ok ? '✔' : '✖'} [${currentStep}] ${name}${detail ? ` — ${detail}` : ''}`);
}

// The step a check belongs to, when a step names its parts.
export function setStep(name) {
  currentStep = name;
}

export async function step(name, body) {
  currentStep = name;
  try {
    await body();
  } catch (error) {
    check('the step runs to the end', false, error.message);
  }
}

// `null` removes the file.
export function write(root, files) {
  for (const [path, content] of Object.entries(files)) {
    if (content === null) {
      rmSync(join(root, path), { force: true });
      continue;
    }
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
}

export const readJson = (path) => (existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null);
export const history = (root) => JSON.parse(node(root, 'scripts/warden/status.mjs', '--history', '--json').text);

// The main branch as the remote holds it, in the tree, before a change pushed from there.
export function upToDate(root) {
  git(root, 'fetch', '--quiet', 'origin');
  git(root, 'reset', '--quiet', '--hard', 'origin/main');
}

// The slot is given back when the remote carries the commit: wait for it before the next push.
export async function slotReleased(root) {
  const slot = join(root, '.work', 'push-slot');
  for (let n = 0; n < 60 && existsSync(slot); n += 1) await new Promise((done) => setTimeout(done, 500));
  return !existsSync(slot);
}

export function newRepo(name, files) {
  const root = join(TRAY, name);
  const remote = join(TRAY, `${name}.git`);
  mkdirSync(root);
  run('git', ['init', '--quiet', '--bare', '-b', 'main', remote], TRAY);
  git(root, 'init', '--quiet', '-b', 'main');
  for (const [key, value] of [['user.name', 'e2e'], ['user.email', 'e2e@example.test'], ['commit.gpgsign', 'false']]) git(root, 'config', key, value);
  git(root, 'remote', 'add', 'origin', remote);
  write(root, files);
  return { root, remote, head: () => run('git', ['--git-dir', remote, 'rev-parse', 'refs/heads/main'], TRAY).text.trim() };
}

export const listedOnWorkstation = (root) => run('git', ['config', '--global', '--get-all', 'warden.projects'], TRAY).text.split(/\r?\n/)
  .some((p) => p.trim() && resolve(p.trim()).toLowerCase() === resolve(root).toLowerCase());

// The project as it was before the kit: committed and pushed without hooks, then the kit installed and committed.
export async function installKit(project, adapt) {
  const { root } = project;
  git(root, 'add', '-A');
  git(root, 'commit', '--quiet', '-m', 'The project, before the rules');
  git(root, 'push', '--quiet', 'origin', 'main');
  // Through the command npx runs (tools/cli.mjs), as whoever installs without the plugin.
  const install = node(root, join(REPO, 'tools', 'cli.mjs'), 'setup', root);
  check('warden setup installs the kit', install.status === 0, install.log);
  check('the install lists the project on the workstation, by its main root, and says it', listedOnWorkstation(root) && /listed on this workstation/.test(install.text), install.log);
  check('the kit and its models are installed', ['scripts/warden/kit.json', 'config/rules.json', 'config/factory.json', '.githooks/pre-push', 'AGENTS.md'].every((c) => existsSync(join(root, c))));
  adapt?.(root);
  const rules = node(root, 'scripts/warden/rules.mjs');
  check('the installed project respects its rules', rules.status === 0, rules.log);
  git(root, 'add', 'scripts/warden', '.githooks', 'config', 'AGENTS.md', 'CLAUDE.md', '.gitignore', '.gitattributes');
  const commit = git(root, 'commit', '--quiet', '-m', 'The repository rules');
  check('the kit commit passes the hook', commit.status === 0, commit.log);
  const push = git(root, 'push', 'origin', 'main');
  check('the kit push passes the hook and arrives', push.status === 0 && project.head() === git(root, 'rev-parse', 'HEAD').text.trim(), push.log);
  check('the slot is given back', await slotReleased(root));
}

export function refusedCommit(root, path, content, rule) {
  write(root, { [path]: content });
  git(root, 'add', path);
  const r = git(root, 'commit', '--quiet', '-m', 'refused');
  check(`a commit is refused: ${rule}`, r.status !== 0 && r.text.includes(`[${rule}] ${path}`), r.log);
  git(root, 'reset', '--quiet', 'HEAD', '--', path);
  rmSync(join(root, path), { force: true });
}

export async function push(project, message, expected) {
  const { root } = project;
  git(root, 'commit', '--quiet', '-am', message);
  const r = git(root, 'push', 'origin', 'main');
  const arrived = project.head() === git(root, 'rev-parse', 'HEAD').text.trim();
  return { ...r, arrived, released: await slotReleased(root), expected: expected.every((m) => r.text.includes(m)) };
}

// The train: agent trees, each with a branch and its deposit at the dock; the factory runs from the root.
export async function train(project, branches) {
  const { root } = project;
  git(root, 'fetch', '--quiet', 'origin');
  const dock = join(root, '.work', 'train-ready');
  mkdirSync(dock, { recursive: true });
  const trees = {};
  for (const { name, files, message } of branches) {
    const tree = join(TRAY, `${root.split(/[\\/]/).pop()}-${name}`);
    trees[name] = tree;
    git(root, 'worktree', 'add', '--quiet', '-b', name, tree, 'origin/main');
    write(tree, files);
    git(tree, 'add', '-A');
    const c = git(tree, 'commit', '--quiet', '-m', message);
    check(`branch ${name} commits in its tree`, c.status === 0, c.log);
    const d = new Date();
    const commit = git(tree, 'rev-parse', 'HEAD').text.trim();
    writeFileSync(join(dock, `${name}.txt`), `tree = ${tree}\nbranch = ${name}\ncommit = ${commit}\ntasks = ${name.toUpperCase()}\ndocked = ${d.getDate()}/${d.getMonth() + 1} ${d.toTimeString().slice(0, 5)}\n`);
  }
  const before = project.head();
  const r = node(root, 'scripts/warden/train.mjs', 'run', '--agent', 'factory');
  const after = project.head();
  const up = run('git', ['--git-dir', project.remote, 'log', '--format=%s', `${before}..${after}`], TRAY).text.split('\n').filter(Boolean);
  return { ...r, up, dock, trees, released: await slotReleased(root) };
}

export function report() {
  const failures = checks.filter((c) => !c.ok);
  const lines = [
    `# Warden kit trial ${PLUGIN.version}`,
    '',
    `${checks.length} checks, ${failures.length} failed. Node ${process.version}, ${process.platform}.`,
    '',
    '| Step | Check | Verdict | Detail |',
    '|---|---|---|---|',
    ...checks.map((c) => `| ${c.step} | ${c.check} | ${c.ok ? 'ok' : '**FAILED**'} | ${c.detail} |`),
    '',
  ];
  writeFileSync(join(OUTPUT, 'report.md'), lines.join('\n'));
  writeFileSync(join(OUTPUT, 'verdicts.json'), `${JSON.stringify(checks, null, 2)}\n`);
  console.log(`\n${checks.length} checks, ${failures.length} failed. Report: ${join(OUTPUT, 'report.md')}`);
  return failures.length === 0;
}
