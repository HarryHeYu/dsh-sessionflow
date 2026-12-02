/**
 * Windows cold-start verification without a shell.
 *
 * Usage:
 *   node scripts/cold-start-windows.mjs <spec> <profile> <core-python>
 *
 * COLD_ROOT must be a scratch path that contains spaces.  All child processes
 * are spawned with shell:false and argv arrays, so a path with spaces is data,
 * not syntax.  No model, credential, real HOME, or real DSH profile is used.
 */

import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';

const [spec, profile, corePython] = process.argv.slice(2);
const coldRoot = process.env['COLD_ROOT'];
if (!spec || !profile || !corePython || !coldRoot) {
  console.error('usage: COLD_ROOT=<path with spaces> node cold-start-windows.mjs <spec> <profile> <core-python>');
  process.exit(2);
}
if (!coldRoot.includes(' ')) {
  console.error('COLD_ROOT must contain a space so argv quoting is actually tested');
  process.exit(2);
}

// On Windows npm installs a `dsh.cmd` shim.  Node's spawnSync with shell:false
// cannot resolve that shim by bare name, and using a shell parent would hide
// the argv bugs this gate exists to catch.  Run the package's JS bin directly with
// the same Node executable instead.
function resolveDshLauncher() {
  if (process.platform !== 'win32') return { command: 'dsh', prefix: [] };
  const dirs = (process.env.PATH ?? '').split(delimiter).filter(Boolean);
  const shim = dirs.map((dir) => join(dir, 'dsh.cmd')).find(existsSync)
    ?? dirs.map((dir) => join(dir, 'dsh.exe')).find(existsSync);
  if (!shim) throw new Error('the globally installed dsh shim is not on PATH');
  const globalRoot = join(dirname(shim), 'node_modules');
  const pkgRoot = join(globalRoot, '@deepseek-ai', 'dsh');
  const pkg = JSON.parse(readFileSync(join(pkgRoot, 'package.json'), 'utf8'));
  const entry = typeof pkg.bin === 'string'
    ? pkg.bin
    : pkg.bin?.dsh ?? Object.values(pkg.bin ?? {})[0];
  if (!entry) throw new Error('the globally installed DSH package has no bin entry');
  return { command: process.execPath, prefix: [join(pkgRoot, entry)] };
}
const dshLauncher = resolveDshLauncher();

const dshHome = join(coldRoot, 'dshhome');
const work = join(coldRoot, 'work');
mkdirSync(dshHome, { recursive: true });
mkdirSync(work, { recursive: true });

const baseEnv = {
  ...process.env,
  DSH_HOME: dshHome,
  VOYAGER_PYTHON: corePython,
};

function run(command, args, extra = {}) {
  const resolved = command === 'dsh' ? dshLauncher : { command, prefix: [] };
  const result = spawnSync(resolved.command, [...resolved.prefix, ...args], {
    cwd: extra.cwd ?? work,
    env: { ...baseEnv, ...(extra.env ?? {}) },
    encoding: 'utf8',
    shell: false,
    windowsHide: true,
    timeout: extra.timeout ?? 600_000,
  });
  if (result.error) throw result.error;
  return result;
}
function must(result, label) {
  if (result.status !== 0) {
    console.error(`FAIL: ${label} (exit ${result.status})`);
    console.error(result.stdout ?? '');
    console.error(result.stderr ?? '');
    process.exit(1);
  }
}
function pass(label) { console.log(`PASS: ${label}`); }

// --- profile creation -------------------------------------------------------
const init = run('dsh', ['--from-default-profile', 'headless', '--profile', profile, '--dump-config']);
must(init, 'profile creation');
const profileDir = join(dshHome, 'profiles', profile);
if (!existsSync(join(profileDir, 'package.json'))) {
  console.error('FAIL: profile has no package.json');
  process.exit(1);
}
pass('INSTALL VERIFIED: throwaway profile created under a spaces path');

// --- plugin install ---------------------------------------------------------
let add = run('dsh', ['plugin', '--profile', profile, 'add', spec]);
if (add.status !== 0) {
  const log = `${add.stdout ?? ''}\n${add.stderr ?? ''}`;
  if (!log.includes('ERR_PNPM_GIT_DEP_PREPARE_NOT_ALLOWED')) {
    must(add, 'dsh plugin add');
  }
  const match = /^\s*(dsh-sessionflow@.*:\s*true)\s*$/m.exec(log);
  if (!match) {
    console.error('FAIL: prepare was blocked but pnpm printed no allowBuilds key');
    process.exit(1);
  }
  const workspace = join(profileDir, 'pnpm-workspace.yaml');
  appendFileSync(workspace, `\nallowBuilds:\n  ${match[1]}\n`, 'utf8');
  console.log(`PASS: PREPARE KEY captured: ${match[1]}`);
  add = run('dsh', ['plugin', '--profile', profile, 'add', spec]);
  must(add, 'dsh plugin add after allowBuilds');
}
pass('INSTALL VERIFIED: dsh plugin add succeeded');

// --- bundle wiring ----------------------------------------------------------
const profilePackage = JSON.parse(readFileSync(join(profileDir, 'package.json'), 'utf8'));
const bundles = profilePackage?.dsh?.profile?.bundles ?? profilePackage?.dsh?.bundles ?? [];
if (!bundles.includes('dsh-sessionflow')) {
  console.error(`FAIL: bundles = ${JSON.stringify(bundles)}`);
  process.exit(1);
}
pass('BUNDLE DISCOVERED: dsh-sessionflow is in the profile bundles');

const installed = join(profileDir, 'node_modules', 'dsh-sessionflow');
if (!existsSync(join(installed, 'lib', 'index.js'))) {
  console.error('FAIL: installed package has no lib/index.js (prepare did not run)');
  process.exit(1);
}
pass('PREPARE RAN: installed package ships built lib/');

const dump = run('dsh', ['--profile', profile, '--dump-config']);
must(dump, 'dsh --dump-config');
if (!`${dump.stdout ?? ''}\n${dump.stderr ?? ''}`.includes('dsh-sessionflow')) {
  console.error('FAIL: plugin layer absent from composed tree');
  process.exit(1);
}
pass('LAYER APPLIED: patch layer is in the composed profile tree');

// --- plugin load ------------------------------------------------------------
const credentialFreeEnv = {
  DEEPSEEK_API_KEY: undefined,
  OPENAI_API_KEY: undefined,
  ANTHROPIC_API_KEY: undefined,
};
const boot = run('dsh', ['--profile', profile, 'windows cold-start probe'], {
  env: credentialFreeEnv,
});
const bootLog = `${boot.stdout ?? ''}\n${boot.stderr ?? ''}`;
writeFileSync(join(coldRoot, 'boot.log'), bootLog, 'utf8');
if (/plugin tree failed to load|Cannot find package|ERR_MODULE_NOT_FOUND/.test(bootLog)) {
  console.error('FAIL: DSH could not import the plugin');
  process.exit(1);
}
if (!bootLog.includes('MISSING_CREDENTIAL')) {
  console.error('FAIL: boot did not reach the credential gate; plugin load is unknown');
  process.exit(1);
}
pass('PLUGIN LOADED: DSH imported the plugin and stopped at the credential gate');

// --- real non-model bridge call ---------------------------------------------
const db = join(coldRoot, 'index with spaces.db');
const query = 'definitely-not-present-zzz 中文 😀';
const bridgeCode = [
  "import { pathToFileURL } from 'node:url';",
  'const installed = process.argv[1];',
  'const db = process.argv[2];',
  'const query = process.argv[3];',
  'const bridge = await import(pathToFileURL(installed + "/lib/bridge.js").href);',
  'const python = process.env.VOYAGER_PYTHON;',
  'const opts = { python, timeoutMs: 120000 };',
  'const cmd = await bridge.resolveVoyager(opts);',
  'const info = await bridge.integrationInfo(opts);',
  'if (info.schema_version !== 1) throw new Error("schema_version is not 1: " + info.schema_version);',
  "bridge.assertCompatible(info);",
  "const r = await bridge.callOp('search', { query, db }, opts);",
  'if (r.query !== query) throw new Error("query did not round-trip");',
  'if (r.count !== 0) throw new Error("empty index was not empty");',
  'console.log("voyager =", cmd.command);',
  'console.log("schema_version =", info.schema_version);',
  'console.log("query =", query);',
].join('\n');
const bridgeCall = run(process.execPath,
  ['--input-type=module', '-e', bridgeCode, installed, db, query]);
must(bridgeCall, 'real non-model bridge call');
pass('BRIDGE EXECUTED: installed plugin reached a real Core over the JSON bridge');

console.log(`ALL CHECKS PASSED (${spec}, ${corePython})`);
