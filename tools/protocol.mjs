#!/usr/bin/env node
// Generate the train vocabulary shipped with the kit. The emitted values come from the scripts and message catalogs.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { ADMISSION_EXEMPTIONS, ADMISSION_EXIT_CODES, ADMISSION_STATES, ADMISSION_TIMEOUT_SECONDS } from '../kit/scripts/warden/admission.mjs';
import { DOCK_STATES } from '../kit/scripts/warden/dock.mjs';
import { CATALOGS } from '../kit/scripts/warden/messages.mjs';
import { BLAMING_CLASSES, EXIT_HALTED, EXIT_INCOMPLETE, NEXT, REFUSAL_CLASSES } from '../kit/scripts/warden/outcome.mjs';
import { HALT_CLASSES, HALT_REASONS, TRAIN_OUTCOMES } from '../kit/scripts/warden/train.mjs';

export const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const PROTOCOL = join(REPO, 'kit', 'scripts', 'warden', 'protocol.json');

export function protocol() {
  const version = JSON.parse(readFileSync(join(REPO, '.claude-plugin', 'plugin.json'), 'utf8')).version;
  return {
    schema: 1,
    kitVersion: version,
    dock: { states: DOCK_STATES, admissionStates: ADMISSION_STATES, exemptions: ADMISSION_EXEMPTIONS },
    train: { haltClasses: HALT_CLASSES, haltReasons: HALT_REASONS, outcomes: TRAIN_OUTCOMES },
    refusals: Object.fromEntries(REFUSAL_CLASSES.map((key) => [key, {
      label: { en: CATALOGS.en[`protocol.class.${key}`], fr: CATALOGS.fr[`protocol.class.${key}`] },
      // A class that blames nobody sends nothing back to the author: no next gesture is invented for it.
      blames: BLAMING_CLASSES.includes(key),
      next: NEXT[key] ?? null,
    }])),
    exits: { incomplete: EXIT_INCOMPLETE, halted: EXIT_HALTED },
    admission: { exitCodes: ADMISSION_EXIT_CODES, otherExit: 'waiting', defaultTimeoutSeconds: ADMISSION_TIMEOUT_SECONDS },
  };
}

export const protocolText = () => `${JSON.stringify(protocol(), null, 2)}\n`;
if (process.argv[1] && resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase()) {
  writeFileSync(PROTOCOL, protocolText());
  console.log('kit/scripts/warden/protocol.json generated.');
}
