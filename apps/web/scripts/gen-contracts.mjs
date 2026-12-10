// Generate TypeScript types from the shared JSON Schemas in contracts/schemas.
// Run with `pnpm --filter web gen:contracts`; CI checks the output is up to date.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import Ajv2020 from 'ajv/dist/2020.js';
import standaloneCode from 'ajv/dist/standalone/index.js';
import { compile } from 'json-schema-to-typescript';

const here = dirname(fileURLToPath(import.meta.url));
const schemasDir = join(here, '../../../contracts/schemas');
const outDir = join(here, '../src/contracts');
const load = (name) => JSON.parse(readFileSync(join(schemasDir, name), 'utf8'));

// Cross-file $refs ("telemetry.schema.json") are resolved relative to `cwd`, i.e. from disk,
// so generation never touches the network.
const banner = `/* Generated from contracts/schemas by apps/web/scripts/gen-contracts.mjs. Do not edit. */`;

for (const [schemaFile, outFile] of [
  ['ws.schema.json', 'ws.ts'],
  ['site.schema.json', 'site.ts'],
  ['fault.schema.json', 'fault.ts'],
  ['ack.schema.json', 'ack.ts'],
  ['history.schema.json', 'history.ts'],
  ['kpis.schema.json', 'kpis.ts'],
  ['task.schema.json', 'task.ts'],
  ['command-request.schema.json', 'command-request.ts'],
  ['task-action.schema.json', 'task-action.ts'],
  ['dispatch-control.schema.json', 'dispatch-control.ts'],
  ['audit.schema.json', 'audit.ts'],
  ['replay.schema.json', 'replay.ts'],
]) {
  const ts = await compile(load(schemaFile), '', {
    bannerComment: banner,
    additionalProperties: false,
    cwd: schemasDir,
    $refOptions: { resolve: { http: false } },
    style: { singleQuote: true, printWidth: 100 },
  });
  writeFileSync(join(outDir, outFile), ts);
  console.log(`wrote src/contracts/${outFile}`);
}

// Validators, compiled ahead of time. Ajv normally turns each schema into JavaScript at runtime
// with \`new Function\`, which the production Content-Security-Policy rightly forbids (no
// 'unsafe-eval'). Ajv's standalone mode writes that same code to a module at build time
// instead, so the browser never evaluates strings.
const VALIDATORS = {
  validateServerMessage: 'ws.schema.json',
  isRobotHistory: 'history.schema.json',
  isFleetKpis: 'kpis.schema.json',
  isAuditLog: 'audit.schema.json',
  isReplay: 'replay.schema.json',
};
const ajv = new Ajv2020({ code: { source: true, esm: true } });
for (const f of ['telemetry.schema.json', 'task.schema.json', ...Object.values(VALIDATORS)]) {
  ajv.addSchema(load(f));
}
const exportsById = Object.fromEntries(
  Object.entries(VALIDATORS).map(([name, file]) => [name, load(file).$id]),
);
writeFileSync(
  join(outDir, 'validators.js'),
  `${banner}\n// @ts-nocheck\n/* eslint-disable */\n${standaloneCode(ajv, exportsById)}\n`,
);
writeFileSync(
  join(outDir, 'validators.d.ts'),
  `${banner}\nimport type { ValidateFunction } from 'ajv';\n` +
    Object.keys(VALIDATORS)
      .map((name) => `export declare const ${name}: ValidateFunction;\n`)
      .join(''),
);
console.log('wrote src/contracts/validators.js (precompiled, no eval at runtime)');
