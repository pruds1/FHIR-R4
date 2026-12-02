import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tsc = join(root, 'node_modules/typescript/lib/tsc.js');
const node = process.execPath;

function run(args) {
  const result = spawnSync(node, args, { cwd: root, stdio: 'inherit' });
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

const projects = [
  'packages/shared-types/tsconfig.json',
  'packages/hl7-parser/tsconfig.json',
  'packages/fhir-mapper/tsconfig.json',
  'packages/test-fixtures/tsconfig.json',
  'packages/shared-types/tsconfig.spec.json',
  'packages/hl7-parser/tsconfig.spec.json',
  'packages/fhir-mapper/tsconfig.spec.json',
  'apps/integration-api/tsconfig.spec.json',
  'tsconfig.epic-spec.json',
];

for (const project of projects) {
  run([tsc, '-p', project, '--pretty', 'false']);
}

const hl7Specs = readdirSync(join(root, '.tools/spec/hl7-parser'))
  .filter((name) => name.endsWith('.spec.js'))
  .map((name) => join('.tools/spec/hl7-parser', name));

run([
  join(root, 'scripts/run-specs.js'),
  ...hl7Specs,
  '.tools/spec/fhir-mapper/mapper.spec.js',
  '.tools/spec/shared-types/index.spec.js',
  '.tools/spec/api/pipeline/integration-pipeline.spec.js',
  '.tools/spec/api/fhir/hapi-fhir-client.spec.js',
  '.tools/spec/epic/integration-api/src/epic/epic-client.spec.js',
]);
