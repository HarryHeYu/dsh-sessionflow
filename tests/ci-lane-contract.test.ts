/**
 * Offline contract for the R22 CI lanes and compatibility claims.
 *
 * No GitHub API calls: the workflow file is the document under test.  This
 * keeps the normal suite hermetic while making the lane semantics difficult to
 * silently regress.
 */

import './isolate.ts';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
const workflow = readFileSync(join(REPO, '.github', 'workflows', 'cold-start.yml'), 'utf8');
const pkg = JSON.parse(readFileSync(join(REPO, 'package.json'), 'utf8')) as {
  version: string;
  scripts: Record<string, string>;
};
const bridge = readFileSync(join(REPO, 'src', 'bridge.ts'), 'utf8');
const readme = readFileSync(join(REPO, 'README.md'), 'utf8');
const pluginTest = readFileSync(join(REPO, 'tests', 'plugin.test.ts'), 'utf8');

test('the workflow separates released-core and core-main lanes', () => {
  assert.match(workflow, /name: plugin integration — released core v1\.8\.0/);
  assert.match(workflow, /name: plugin integration — core main/);
  assert.match(workflow, /CORE_LANE: released/);
  assert.match(workflow, /CORE_LANE: main/);
  assert.match(workflow, /EXPECTED_CORE_REF: v1\.8\.0/);
  assert.match(workflow, /EXPECTED_CORE_VERSION: 1\.8\.0/);
  assert.match(workflow, /EXPECTED_CORE_VERSION: 1\.8\.1/,
    'the main lane must expect the current Core main version');
  assert.match(workflow, /EXPECTED_SCHEMA: "1"/);
  assert.match(workflow, /ref: \$\{\{ env\.EXPECTED_CORE_REF \}\}/,
    'the released lane must actually check out the pinned Core ref');
});

test('Windows cold-start uses both Core lanes and a spaces path', () => {
  assert.match(workflow, /name: windows cold-start \(\$\{\{ matrix\.label \}\}\)/);
  assert.match(workflow, /core_ref: v1\.8\.0, core_version: 1\.8\.0, label: released-core/);
  assert.match(workflow, /core_ref: main, core_version: 1\.8\.1, label: core-main/);
  assert.match(workflow, /session flow test/,
    'Windows scratch must include a path with spaces');
  assert.match(workflow, /cold-start-windows\.mjs/);
  const winScript = readFileSync(join(REPO, 'scripts', 'cold-start-windows.mjs'), 'utf8');
  assert.doesNotMatch(winScript, /shell:\s*true/,
    'the Windows gate must not hide argv bugs behind a shell');
  assert.match(winScript, /shell:\s*false/);
  assert.match(winScript, /resolveDshLauncher/,
    'Windows must resolve the npm dsh bin without a shell');
  assert.match(winScript, /dsh\.cmd/,
    'Windows must locate the npm shim, not the Node executable directory');
  assert.match(winScript, /process\.execPath/,
    'the dsh bin must be launched by Node directly');
});

test('compatibility contract is machine-readable without a new protocol file', () => {
  assert.equal(pkg.version, '1.4.1');
  assert.match(readme, /Core v1\.8\.0 is the current released Core/);
  assert.match(bridge, /REQUIRED_SCHEMA_VERSION\s*=\s*1/);
  assert.equal(existsSync(join(REPO, 'tests', 'core-compatibility.test.ts')), true);
  for (const name of [
    'sessionflow_continue', 'sessionflow_current_work', 'sessionflow_evidence_verify',
    'sessionflow_merge', 'sessionflow_recent', 'sessionflow_search', 'sessionflow_session',
  ]) {
    assert.ok(pluginTest.includes(`'${name}'`), `seven-tool contract lost ${name}`);
  }
});

test('artifact provenance gate runs inside the required npm test command', () => {
  assert.match(pkg.scripts['test'] ?? '', /tests\/\*\*\/\*\.test\.ts/);
  assert.equal(existsSync(join(REPO, 'tests', 'release-artifact-consistency.test.ts')), true);
  assert.match(workflow, /npm test/);
});
