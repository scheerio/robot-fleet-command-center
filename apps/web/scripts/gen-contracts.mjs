// Generate TypeScript types from the shared JSON Schemas in contracts/schemas.
// Run with `pnpm --filter web gen:contracts`; CI checks the output is up to date.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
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
