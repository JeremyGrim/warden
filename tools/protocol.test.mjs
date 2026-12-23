import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { ADMISSION_EXEMPTIONS, ADMISSION_STATES } from '../kit/scripts/warden/admission.mjs';
import { DOCK_STATES } from '../kit/scripts/warden/dock.mjs';
import { REFUSAL_CLASSES } from '../kit/scripts/warden/outcome.mjs';
import { HALT_CLASSES, HALT_REASONS, TRAIN_OUTCOMES } from '../kit/scripts/warden/train.mjs';
import { PROTOCOL, REPO, protocol, protocolText } from './protocol.mjs';

const source = (name) => readFileSync(join(REPO, 'kit', 'scripts', 'warden', `${name}.mjs`), 'utf8');
const matches = (text, expression) => [...text.matchAll(expression)].map((match) => match.slice(1).find(Boolean));

test('the installed protocol matches the generator and has both labels', () => {
  assert.equal(readFileSync(PROTOCOL, 'utf8'), protocolText());
  for (const item of Object.values(protocol().refusals)) {
    assert.ok(item.label.en);
    assert.ok(item.label.fr);
    assert.ok(item.next);
  }
});

test('every emitted admission state, train outcome, halt and refusal class is represented', () => {
  const admission = source('admission');
  const train = source('train');
  const dock = source('dock');
  const outcome = source('outcome');
  assert.deepEqual([...new Set(matches(admission, /state: '([^']+)'/g))].sort(), [...ADMISSION_STATES].sort());
  for (const state of matches(dock, /a\.state !== '([^']+)'/g)) assert.ok(ADMISSION_STATES.includes(state), state);
  const outcomes = /outcome: halted \? '([^']+)' : stopped \? '([^']+)' : '([^']+)'/.exec(train);
  assert.ok(outcomes);
  assert.deepEqual(outcomes.slice(1).sort(), [...TRAIN_OUTCOMES].sort());
  for (const cls of matches(train, /new Halt\('([^']+)'/g)) assert.ok(HALT_CLASSES.includes(cls), cls);
  const failureBody = outcome.split('export function failureClass')[1].split('const cut')[0];
  const emittedClasses = [...new Set([...matches(train, /class: '([^']+)'/g), ...matches(failureBody, /return '([^']+)'/g), 'baseline'])].sort();
  assert.deepEqual(emittedClasses, [...REFUSAL_CLASSES].sort());
  for (const reason of matches(train, /new Halt\('[^']+', [^\n]+, '([^']+)'\)/g)) assert.ok(HALT_REASONS.includes(reason), reason);
  assert.deepEqual(DOCK_STATES, ['ready', 'refused', 'taken']);
  assert.deepEqual(ADMISSION_EXEMPTIONS, ['config', 'kit']);
});
