// The end-to-end trial of the project's admission (docs/admission.md), on the Node-only project of e2e.mjs: a command
// declared in config/factory.json that admits a deposit, refuses one for a train, and does not answer for a third; the
// train takes only the admitted one, refuses nobody, says why in its log and in the status, and asks again at the next
// train; a configuration change written by the kit is admitted by its content, without asking; a deposit named like a
// kit update, with other content, is asked like the others.

import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { check, git, node, OUTPUT, push, run, slotReleased, step, train, TRAY, upToDate } from './e2e-harness.mjs';

// The admission: it answers as `answers.json` says for each deposit, and writes down every question in `calls.jsonl`.
const PROGRAM = [
  "import { appendFileSync, readFileSync } from 'node:fs';",
  "const request = JSON.parse(readFileSync(0, 'utf8'));",
  "appendFileSync(process.argv[2], `${JSON.stringify(request)}\\n`);",
  "const answer = JSON.parse(readFileSync(process.argv[3], 'utf8'))[request.deposit] ?? { code: 0 };",
  'if (answer.out) process.stdout.write(answer.out);',
  'if (answer.err) process.stderr.write(answer.err);',
  'process.exitCode = answer.code;',
  '',
].join('\n');

export async function admissionTrial(project) {
  const { root } = project;
  // In the work folder, ignored by Git: a committed configuration names no path of the workstation (the secret rule).
  const program = join(root, '.work', 'admission.mjs');
  const calls = join(root, '.work', 'admission-calls.jsonl');
  const answers = join(root, '.work', 'admission-answers.json');
  const asked = () => (existsSync(calls) ? readFileSync(calls, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
  const answer = (map) => writeFileSync(answers, JSON.stringify(map));
  const dock = join(root, '.work', 'train-ready');

  await step('B. The project admits each deposit before the train takes it', async () => {
    upToDate(root);
    writeFileSync(program, PROGRAM);
    answer({
      'agent-adm-no.txt': { code: 1, out: '\nPRX-12: the task is not closed\n' },
      'agent-adm-silent.txt': { code: 2, err: 'tracker unreachable\n' },
      'kit.txt': { code: 1, out: 'not a kit update\n' },
    });
    const factory = JSON.parse(readFileSync(join(root, 'config/factory.json'), 'utf8'));
    // The steps before leave the project blocking what was not verified, with no advisory database, and a deposit
    // waiting on that halt: this scenario starts from a train that can go up.
    factory.verify.when_missing = 'record';
    for (const file of ['agent-i.txt', 'agent-i.admission.json', '_halt.json']) rmSync(join(dock, file), { force: true });
    factory.train.admission = { command: ['node', '.work/admission.mjs', '.work/admission-calls.jsonl', '.work/admission-answers.json'], timeout_seconds: 20 };
    writeFileSync(join(root, 'config/factory.json'), `${JSON.stringify(factory, null, 2)}\n`);
    const checked = node(root, 'scripts/warden/change.mjs', 'check', 'config/factory.json', '--from', join(root, 'config/factory.json'));
    check('the admission key passes the configuration schema', checked.status === 0 && !checked.text.includes('train.admission'), checked.log);
    git(root, 'add', 'config/factory.json');
    const setup = await push(project, 'the project admits its deposits', []);
    check('the factory configuration with an admission goes up', setup.status === 0 && setup.arrived, setup.log);

    const first = await train(project, [
      { name: 'agent-adm-yes', message: 'admitted', files: { 'src/yes.mjs': 'export const yes = 1;\n' } },
      { name: 'agent-adm-no', message: 'refused for a train', files: { 'src/no.mjs': 'export const no = 1;\n' } },
      { name: 'agent-adm-silent', message: 'no answer', files: { 'src/silent.mjs': 'export const silent = 1;\n' } },
      { name: 'kit', message: 'not a kit update', files: { 'src/fake-kit.mjs': 'export const fake = 1;\n' } },
    ]);
    const refusalFiles = ['agent-adm-no', 'agent-adm-silent', 'kit'].filter((n) => existsSync(join(dock, `${n}.refusal.json`)));
    check('only the admitted deposit goes up, and nobody is refused', first.status === 0 && first.up.join(',') === 'admitted' && refusalFiles.length === 0, `${first.up.join(', ')} ${refusalFiles.join(', ')} — ${first.log}`);
    check('the train log says the refusal with its cause, and the silence of the admission', first.text.includes('refused by the admission: PRX-12: the task is not closed') && first.text.includes('the admission did not answer (exit code 2)'), first.log);
    const request = asked().find((c) => c.deposit === 'agent-adm-yes.txt');
    check('the admission receives the deposit, its commit, the base and its raw fields', request?.branch === 'agent-adm-yes' && /^[0-9a-f]{40}$/.test(request.commit) && /^[0-9a-f]{40}$/.test(request.base) && request.fields?.tasks === 'AGENT-ADM-YES' && request.tasks[0] === 'AGENT-ADM-YES', JSON.stringify(request));
    check('a deposit named kit.txt with other content is asked, and not taken', asked().some((c) => c.deposit === 'kit.txt') && existsSync(join(dock, 'kit.txt')));

    const status = JSON.parse(node(root, 'scripts/warden/status.mjs', '--json').text);
    const ready = (name) => status.dock.ready.find((d) => d.name === name);
    const no = ready('agent-adm-no.txt');
    const silent = ready('agent-adm-silent.txt');
    writeFileSync(join(OUTPUT, 'admission-status.json'), `${JSON.stringify({ ready: status.dock.ready, refused: status.dock.refused.map((d) => d.name) }, null, 2)}\n`);
    check('status.mjs --json gives, among the ready deposits, the cause of the refusal and the silence', no?.admission?.state === 'refused' && no.admission.cause === 'PRX-12: the task is not closed' && no.refused === null && silent?.admission?.state === 'waiting' && silent.admission.detail === 'exit code 2', JSON.stringify({ no, silent }));
    const watching = run(process.execPath, ['scripts/warden/train.mjs', 'watch'], root, 8000);
    check('watch does not leave again at once for deposits the admission just held', watching.status === null && !watching.text.includes('Branches ready'), watching.log);

    // The next train: the same commits are asked again and admitted; a configuration change goes up without a question.
    answer({ 'kit.txt': { code: 1, out: 'not a kit update\n' } });
    const disk = JSON.parse(readFileSync(join(root, 'config/disk.json'), 'utf8'));
    const text = join(TRAY, 'admission-disk.json');
    writeFileSync(text, `${JSON.stringify({ ...disk, max_worktrees: (disk.max_worktrees ?? 2) + 1 }, null, 2)}\n`);
    const deposited = node(root, 'scripts/warden/change.mjs', 'deposit', 'config/disk.json', '--from', text);
    check('a configuration change is deposited as the kit writes it', deposited.status === 0 && existsSync(join(dock, 'config-disk.txt')), deposited.log);
    const before = asked().filter((c) => c.deposit === 'agent-adm-no.txt').map((c) => c.commit);
    const next = node(root, 'scripts/warden/train.mjs', 'run', '--agent', 'factory');
    const after = asked().filter((c) => c.deposit === 'agent-adm-no.txt').map((c) => c.commit);
    const onMain = (path) => run('git', ['--git-dir', project.remote, 'show', `main:${path}`], TRAY).text;
    check('at the next train, the same commit is asked again and goes up', next.status === 0 && after.length === 2 && after[0] === after[1] && after[0] === before[0] && onMain('src/no.mjs').includes('no') && onMain('src/silent.mjs').includes('silent'), next.log);
    check('the configuration change goes up without asking the admission', JSON.parse(onMain('config/disk.json') || '{}').max_worktrees === (disk.max_worktrees ?? 2) + 1 && !asked().some((c) => c.deposit === 'config-disk.txt') && next.text.includes('a configuration change, checked by its content'), next.log);
    check('no admission answer is left for the deposits that went up', !['agent-adm-no', 'agent-adm-silent', 'config-disk'].some((n) => existsSync(join(dock, `${n}.admission.json`))));
    await slotReleased(root);

    // The project removes its admission: the train goes back to what it did without one.
    rmSync(join(dock, 'kit.txt'), { force: true });
    upToDate(root);
    const plain = JSON.parse(readFileSync(join(root, 'config/factory.json'), 'utf8'));
    delete plain.train.admission;
    writeFileSync(join(root, 'config/factory.json'), `${JSON.stringify(plain, null, 2)}\n`);
    git(root, 'add', 'config/factory.json');
    const removed = await push(project, 'no admission', []);
    const count = asked().length;
    const empty = node(root, 'scripts/warden/train.mjs', 'run', '--agent', 'factory');
    check('without the key, nothing is asked and no answer is left at the dock', removed.arrived && empty.status === 0 && asked().length === count && !existsSync(join(dock, 'kit.admission.json')), `${removed.log} ${empty.log}`);
    await slotReleased(root);
  });
}
