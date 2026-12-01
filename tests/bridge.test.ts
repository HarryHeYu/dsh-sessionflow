/**
 * dsh-sessionflow — bridge contract tests.
 *
 * Two layers:
 *
 *  * **mechanics** — resolution, timeouts, malformed JSON, non-zero exits, and
 *    the compatibility gate, proven against stub executables so they are
 *    hermetic and fast;
 *  * **integration** — the real JSON round-trip against the installed
 *    sessionFlow core, using queries that are deterministic on any index (a
 *    gibberish term, a gibberish repo).  Read-only, with one exception:
 *    `merge` compiles a bundle, and those tests pass an explicit `-o` into a
 *    temp dir — the core's default is `~/.voyager/bundles/`, which would put
 *    scratch in the developer's real profile and, because the default name is
 *    the member list plus a one-second timestamp, would collide with any other
 *    suite running at the same time.
 */

// FIRST: redirect HOME/USERPROFILE/APPDATA/LOCALAPPDATA at a throwaway dir
// before anything spawns a child that would read them.  See tests/isolate.ts.
import './isolate.ts';
import { REAL_HOME, TEST_HOME, appdataIsShared, isIsolated } from './isolate.ts';

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFile, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';

const exec = promisify(execFile);

// Captured before the first `await` suspends this module.  The mechanics tests
// below empty `PATH` to prove that discovery fails, and a test body can run
// while this module's top-level `await` is suspended — so anything that needs
// to spawn an interpreter must pass this explicitly rather than read the
// ambient value later.  (Without it the integration suite below skipped on
// every machine, reporting "no python with the voyager package" for a python
// that was right there.)
const PATH_AT_LOAD = process.env['PATH'] ?? '';

// Captured at module load, before any test body can run.  The issue-#6
// regression re-runs this whole file in a child with VOYAGER_BIN /
// VOYAGER_PYTHON set to sentinels; the child asserts these two values
// survived every mechanics test.  Reading them at load (rather than inside
// the assertion) means a leak cannot hide by being re-read after the fact.
const AMBIENT_VOYAGER_BIN_AT_LOAD = process.env['VOYAGER_BIN'];
const AMBIENT_VOYAGER_PYTHON_AT_LOAD = process.env['VOYAGER_PYTHON'];
/** Set only in the guarded child re-run of the issue-#6 regression below. */
const ISSUE6_CHILD = process.env['SESSIONFLOW_ISSUE6_CHILD'] === '1';
/** Sentinel values the parent injects, so a leaked `delete` is observable. */
const ISSUE6_BIN_SENTINEL = 'dsh-sessionflow-issue6-voyager-bin';
const ISSUE6_PYTHON_SENTINEL = 'dsh-sessionflow-issue6-voyager-python';

/**
 * How long to wait for a *test-spawned* core.
 *
 * These tests assert what the core returned, never how fast it returned, and
 * spawning a Python interpreter under load is the slowest thing here.  The
 * product's own deadline (20 s) is a policy for interactive use and has its own
 * tests below; applying it here only measures how busy the machine is — it
 * produced a failure in a run where a `merge` took longer than 20 s to start,
 * in a test whose subject was the output path.
 */
const TEST_CALL_TIMEOUT_MS = 120_000;

/** How long this machine takes to start a Node process, measured once. */
let coldStartMs: number | null = null;
async function nodeColdStartMs(): Promise<number> {
  if (coldStartMs !== null) return coldStartMs;
  const t0 = Date.now();
  await execHermetic(process.execPath, ['-e', 'process.exit(0)']);
  coldStartMs = Math.max(Date.now() - t0, 25);
  return coldStartMs;
}

/** Spawn with the PATH this module started with, whatever the tests have done. */
function execHermetic(file: string, args: string[]) {
  return exec(file, args, { env: { ...process.env, PATH: PATH_AT_LOAD } });
}

/**
 * Save/restore for the environment a test is about to mutate.
 *
 * Issue #6: the three mechanics tests below used to delete `VOYAGER_BIN` and
 * `VOYAGER_PYTHON` but restore only `PATH`.  `node:test` runs the tests in a
 * file sequentially in one process, so those deletions leaked into the later
 * ambient-env integration tests — when a configured core was the *only* way to
 * reach a real core (no shim on PATH), they failed with `VOYAGER_NOT_FOUND`.
 * A test must not mutate the process environment it inherited.
 *
 * The restore-or-delete pattern is the same one `recent-provider.test.ts` uses
 * for `SESSIONFLOW_ECHO_FILE`: a key that was absent must be deleted again,
 * not set to `undefined` (which Node would coerce to the string "undefined").
 */
async function withEnvRestored<T>(keys: string[], fn: () => T | Promise<T>): Promise<T> {
  const saved = new Map<string, string | undefined>();
  for (const key of keys) saved.set(key, process.env[key]);
  const restore = () => {
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  };
  // `fn` is awaited *inside* the try so the environment is only restored after
  // the async work settles.  Restoring in the microtask that calls `fn()` would
  // put the ambient values back while `resolveVoyager` is still probing, and a
  // real core on PATH would make a "no core" test pass by mistake.
  try {
    return await fn();
  } finally {
    restore();
    resetBridgeCache();
  }
}

/** The three mechanics tests that must prove discovery fails with no core. */
function withoutVoyagerEnv<T>(fn: () => T | Promise<T>): Promise<T> {
  return withEnvRestored(['PATH', 'VOYAGER_BIN', 'VOYAGER_PYTHON'], async () => {
    process.env['PATH'] = '';
    delete process.env['VOYAGER_BIN'];
    delete process.env['VOYAGER_PYTHON'];
    resetBridgeCache();
    return await fn();
  });
}

// Temporary indexes are created under the OS temp dir and removed on exit:
// a test suite must not leave scratch behind, least of all on a drive it does
// not own.  Set SESSIONFLOW_TEST_TMPDIR to redirect them.
const createdTmpDirs: string[] = [];

function makeTmpDir(prefix: string): string {
  const dir = mkdtempSync(join(process.env['SESSIONFLOW_TEST_TMPDIR'] ?? tmpdir(), prefix));
  createdTmpDirs.push(dir);
  return dir;
}

after(() => {
  for (const dir of createdTmpDirs) {
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      // best effort: a leftover temp dir must never fail the suite
    }
  }
});

import {
  VoyagerError,
  CORE_INSTALL_HINT,
  assertCompatible,
  callOp as callOpRaw,
  integrationInfo,
  resetBridgeCache,
  resolveVoyager,
  runJson,
  unresolvableCoreError,
  type BridgeOptions,
} from '../lib/bridge.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const FIXTURES = join(HERE, 'fixtures');

/** A stub core run through the Node binary, so no shell wrapper is needed. */
function stub(name: string, extra: BridgeOptions = {}): BridgeOptions {
  return {
    voyagerBin: process.execPath,
    voyagerArgs: [join(FIXTURES, name)],
    // Same reasoning as TEST_CALL_TIMEOUT_MS: these tests check error mapping
    // and argument forwarding, not latency.  A test that is *about* the
    // deadline passes its own `timeoutMs`, which wins.
    timeoutMs: TEST_CALL_TIMEOUT_MS,
    ...extra,
  };
}

/**
 * The interpreter the seeding step proved works, once it has been found.
 *
 * Declared before the first `await` so a test body that runs while this
 * module's top-level await is still pending reads `null` rather than hitting
 * the temporal dead zone of a `const` further down the file.
 */
let provenPython: string | null = null;

/**
 * Integration calls go through a **known-good** interpreter instead of making
 * the bridge scan `PATH` again.
 *
 * The seeding step above already ran `python -c …` successfully, so which
 * interpreter has the package is not in question — but a bare `callOp` would
 * rediscover it by probing candidates, and that probe spawns an interpreter
 * and imports a package.  Under load that is slow, and a discovery that is
 * merely slow used to surface as `VOYAGER_NOT_FOUND` on a machine where the
 * core was installed and working: a contract test failing for an environmental
 * reason, reported as if the plugin could not reach the core.
 *
 * Pinning it makes these tests deterministic about *which* interpreter they
 * mean.  `PATH` discovery is not left untested — it has its own tests below,
 * and in `cold-start.test.ts`.
 *
 * Calls that pass an explicit `voyagerBin` (every stub-based mechanics test)
 * are left alone: the configured command is authoritative and adding a
 * fallback candidate to it would change what those tests prove.
 */
function callOp<T>(op: string, params: Record<string, unknown>,
                   opts: BridgeOptions = {}): Promise<T> {
  const base: BridgeOptions =
    opts.voyagerBin === undefined && provenPython
      ? { python: provenPython, timeoutMs: TEST_CALL_TIMEOUT_MS }
      : {};
  return callOpRaw<T>(op, params, { ...base, ...opts });
}

// --- mechanics --------------------------------------------------------------

/** What a user is shown: describeError() joins message and detail. */
function shown(e: VoyagerError): string {
  return e.detail ? `${e.message}\n${e.detail}` : e.message;
}

test('a missing core points at the source install, never at pipx', async () => {
  await withoutVoyagerEnv(() => assert.rejects(
    () => resolveVoyager({ python: 'C:/nope/python.exe' }),
    (e: unknown) =>
      e instanceof VoyagerError &&
      e.code === 'VOYAGER_NOT_FOUND' &&
      // What the user sees is message + detail, so the hint may sit in either.
      // PyPI is an unrelated library, so a pipx hint would send the user to
      // the wrong project.
      /github\.com\/HarryHeYu\/sessionFlow/.test(shown(e)) &&
      !/pipx/.test(shown(e)),
  ));
});

test('a configured core that fails is named, and is not silently replaced', async () => {
  const bin = process.execPath;
  const stub = join(FIXTURES, 'stub-nocore.mjs');
  await withoutVoyagerEnv(() => assert.rejects(
    () => resolveVoyager({ voyagerBin: bin, voyagerArgs: [stub] }),
    (e: unknown) =>
      e instanceof VoyagerError &&
      e.code === 'VOYAGER_NOT_FOUND' &&
      // Naming the operator's own command is the whole point: the generic
      // "not installed" text would send them looking for a core they already
      // configured.
      e.message.includes(bin) &&
      e.message.includes(stub) &&
      /does not work/.test(e.message) &&
      /exited 127/.test(e.message) &&
      /configured core does not work/.test(e.message) &&
      // ...and it must say that falling back is what it refused to do, so the
      // operator knows the choice was deliberate and how to opt back in.
      /Refusing to fall back/.test(e.detail ?? '') &&
      /voyagerBin/.test(e.detail ?? ''),
  ));
});

test('a PATH core is still used when nothing is configured', async () => {
  // The same broken command, reached the other way: unconfigured, the plugin
  // is free to discover the core, and the discovery failure is the generic
  // one.  This is the contrast that makes the test above meaningful.
  await withoutVoyagerEnv(() => assert.rejects(
    () => resolveVoyager({ python: 'C:/nope/python.exe' }),
    (e: unknown) =>
      e instanceof VoyagerError &&
      e.code === 'VOYAGER_NOT_FOUND' &&
      !/Refusing to fall back/.test(e.detail ?? ''),
  ));
});

// Issue #6 regression, child half.  The parent (below) re-runs this whole file
// with VOYAGER_BIN / VOYAGER_PYTHON set to sentinels and a PATH with no core
// fallback.  The three mechanics tests above delete those keys to prove
// discovery fails; this checks they put them back.  On the pre-fix code the
// deletions leaked and this assertion failed — which is the point.  It needs
// no real core, so it cannot skip into a false green.
if (ISSUE6_CHILD) {
  test('the mechanics tests restore VOYAGER_BIN / VOYAGER_PYTHON, not just PATH (issue #6)', () => {
    assert.equal(process.env['VOYAGER_BIN'], AMBIENT_VOYAGER_BIN_AT_LOAD,
      'VOYAGER_BIN leaked out of a mechanics test');
    assert.equal(process.env['VOYAGER_PYTHON'], AMBIENT_VOYAGER_PYTHON_AT_LOAD,
      'VOYAGER_PYTHON leaked out of a mechanics test');
    assert.equal(process.env['PATH'], PATH_AT_LOAD,
      'PATH leaked out of a mechanics test');
  });
} else {
  // Issue #6 regression, parent half.  This is the exact command shape the
  // maintainer used (`node --test tests/bridge.test.ts`) with the leak's
  // trigger: VOYAGER_BIN / VOYAGER_PYTHON configured and no core on PATH.
  // A reduced PATH makes the child hermetic (integration tests skip because
  // no interpreter can seed an index), so this needs no installed core and
  // cannot skip into a false green.  The child-half assertion above is what
  // turns red when a mechanics test leaks the two keys.
  test('a whole-file run with VOYAGER_BIN configured and no PATH fallback stays green (issue #6)', () => {
    // `node --test` sets NODE_TEST_CONTEXT=child for its own file processes.
    // A nested `node --test` inheriting it recursively skips every file and
    // reports nothing ("node:test run() is being called recursively"), which
    // would turn this regression into a silent no-op.  Delete it so the child
    // is a standalone top-level run.
    const childEnv = { ...process.env } as Record<string, string | undefined>;
    delete childEnv['NODE_TEST_CONTEXT'];
    const res = spawnSync(
      process.execPath,
      ['--experimental-strip-types', '--test', fileURLToPath(import.meta.url)],
      {
        encoding: 'utf8',
        timeout: 180_000,
        env: {
          ...childEnv,
          SESSIONFLOW_ISSUE6_CHILD: '1',
          VOYAGER_BIN: ISSUE6_BIN_SENTINEL,
          VOYAGER_PYTHON: ISSUE6_PYTHON_SENTINEL,
          // A non-empty path that does not exist: no `voyager` shim and no
          // python launcher to fall back on, so the child's integration tests
          // skip.  It must be non-empty because POSIX `execvp` falls back to a
          // default search path when PATH is unset *or empty* — that would let
          // a system python resolve and make this regression non-hermetic.
          PATH: join(tmpdir(), 'dsh-sessionflow-issue6-empty-path'),
        },
      },
    );
    assert.equal(res.error, undefined, `the child re-run failed to start: ${res.error?.message ?? ''}`);
    assert.equal(res.status, 0,
      `a whole-file run with VOYAGER_BIN configured and no PATH fallback had failures:\n` +
      (res.stdout ?? '') + (res.stderr ?? ''));
    // Guard against a child that was a no-op (e.g. the file failed to load and
    // reported zero tests).  Both the mechanics tests and the env assertion
    // must actually have run and passed.
    assert.match(res.stdout ?? '', /a missing core points at the source install/,
      'the child never ran the mechanics tests — the regression proved nothing');
    assert.match(res.stdout ?? '', /the mechanics tests restore VOYAGER_BIN/,
      'the child never ran the env-restoration assertion — the regression proved nothing');
    assert.match(res.stdout ?? '', /fail 0/,
      'the child reported a failure');
  });
}

test('non-JSON output becomes a BAD_JSON error, not a parse crash', async () => {
  resetBridgeCache();
  await assert.rejects(
    () => callOp('search', { query: 'x' }, stub('stub-badjson.mjs')),
    (e: unknown) => e instanceof VoyagerError && e.code === 'BAD_JSON',
  );
});

test('a configured core that answers non-JSON is not reported as missing', async () => {
  // V04: the program ran and exited 0, so "install the core" is the wrong
  // advice. The failure must carry BAD_JSON and found=true semantics.
  resetBridgeCache();
  await withoutVoyagerEnv(() => assert.rejects(
    () => resolveVoyager(stub('stub-probe-nonjson.mjs')),
    (e: unknown) =>
      e instanceof VoyagerError &&
      e.code === 'INCOMPATIBLE' &&
      /BAD_JSON/.test(shown(e)) &&
      /non-JSON/.test(shown(e)),
  ));
});

test('a probe JSON without schema_version names the protocol gap', async () => {
  resetBridgeCache();
  await withoutVoyagerEnv(() => assert.rejects(
    () => resolveVoyager(stub('stub-probe-noschema.mjs')),
    (e: unknown) =>
      e instanceof VoyagerError &&
      e.code === 'INCOMPATIBLE' &&
      /schema_version/.test(shown(e)),
  ));
});

test('discovery failures keep timeout and spawn/exit causes distinguishable', () => {
  const e = unresolvableCoreError([
    { ok: false, found: false, code: 'VOYAGER_NOT_FOUND', reason: 'not on PATH' },
    { ok: false, found: false, code: 'TIMEOUT', reason: 'timed out' },
    { ok: false, found: false, code: 'CLI_FAILED', reason: 'could not start' },
    { ok: false, found: true, code: 'BAD_JSON', reason: 'answered non-JSON' },
  ]);
  // One found=true answer is enough: a core exists but cannot be used.
  assert.equal(e.code, 'INCOMPATIBLE');
  for (const tag of ['VOYAGER_NOT_FOUND', 'TIMEOUT', 'CLI_FAILED', 'BAD_JSON']) {
    assert.match(e.detail ?? '', new RegExp(tag),
      `${tag} was flattened out of the diagnostic detail`);
  }
});

test('a valid api answer followed by a non-zero exit is rejected', async () => {
  // V05: the real `voyager api` exits 0 on normal and op-error paths; a
  // non-zero exit after a JSON answer can only come from a broken wrapper or
  // a dying process, so accepting the answer would hide the failure.
  resetBridgeCache();
  await assert.rejects(
    () => callOp('integration_info', {}, stub('stub-api-exit3.mjs')),
    (e: unknown) =>
      e instanceof VoyagerError &&
      e.code === 'CLI_FAILED' &&
      /exit code 3/.test(e.message),
  );
});

test('a hanging op hits the deadline and becomes TIMEOUT', async () => {
  resetBridgeCache();
  await assert.rejects(
    () => callOp('search', { query: 'x' }, stub('stub-hang.mjs', { timeoutMs: 800 })),
    (e: unknown) => e instanceof VoyagerError && e.code === 'TIMEOUT',
  );
});

test('a slow but working core is still discovered, whatever the per-call deadline', async () => {
  // Discovery has its own budget: the probe spawns an interpreter and imports
  // a package, which costs far more than a call on an already-resolved command.
  // Here the core answers in 2.5 s and the caller's per-call deadline is 400 ms.
  // If the probe shared that deadline, discovery would fail and the user would
  // be told the core is not installed -- while it is installed and working.
  resetBridgeCache();
  process.env['SESSIONFLOW_TEST_DELAY_MS'] = '2500';
  try {
    const cmd = await resolveVoyager(stub('stub-slow.mjs', { timeoutMs: 400 }));
    assert.equal(cmd.command, process.execPath);
  } finally {
    delete process.env['SESSIONFLOW_TEST_DELAY_MS'];
    resetBridgeCache();
  }
});

test('concurrent resolutions share one probe instead of racing', async () => {
  // The cache is only populated once a probe has *finished*, so without an
  // in-flight guard every concurrent caller starts its own — and DSH can issue
  // several tool calls in one turn, each of which resolves.  Three callers must
  // cost one interpreter spawn, not three.
  resetBridgeCache();
  const record = join(makeTmpDir('dsh-sessionflow-count-'), 'calls.txt');
  writeFileSync(record, '');
  const saved = process.env['SESSIONFLOW_ECHO_FILE'];
  process.env['SESSIONFLOW_ECHO_FILE'] = record;
  try {
    const opts = stub('stub-counting.mjs');
    const resolved = await Promise.all([
      resolveVoyager(opts), resolveVoyager(opts), resolveVoyager(opts),
    ]);
    for (const r of resolved) assert.equal(r.command, process.execPath);

    const probes = readFileSync(record, 'utf8')
      .split('\n').filter((l) => l.trim() === 'probe').length;
    assert.equal(probes, 1,
      `three concurrent resolutions ran ${probes} probes; they must share one`);
  } finally {
    if (saved === undefined) delete process.env['SESSIONFLOW_ECHO_FILE'];
    else process.env['SESSIONFLOW_ECHO_FILE'] = saved;
    resetBridgeCache();
  }
});

test('a changed configuration re-resolves instead of reusing the cache', async () => {
  // The cache key covers voyagerBin, voyagerArgs and python.  If it did not, a
  // plugin reconfigured at runtime would keep talking to the previous core --
  // and since `voyagerArgs` carries `--db`, that means answering from the wrong
  // index while looking perfectly healthy.
  resetBridgeCache();
  const first = await resolveVoyager(stub('stub-echo.mjs'));
  assert.ok(first.prefixArgs[0]?.endsWith('stub-echo.mjs'), first.prefixArgs[0]);
  const second = await resolveVoyager(stub('stub-counting.mjs'));
  assert.ok(second.prefixArgs[0]?.endsWith('stub-counting.mjs'),
    'the second configuration reused the first resolution');
  resetBridgeCache();
});

test('the deadline kills the child, not just the promise', async () => {
  resetBridgeCache();
  const marker = join(makeTmpDir('dsh-sessionflow-kill-'), 'marker.txt');
  writeFileSync(marker, '');
  process.env['SESSIONFLOW_TEST_MARKER'] = marker;
  try {
    // The deadline has to be long enough that the child is definitely running
    // (or the test proves nothing) and short enough to be a deadline.  A fixed
    // number cannot do both when a cold start varies by an order of magnitude
    // with machine load, so it is derived from a measured cold start.
    const deadlineMs = Math.max(6000, 20 * await nodeColdStartMs());
    await assert.rejects(
      () => callOp('search', { query: 'x' }, stub('stub-marker.mjs', { timeoutMs: deadlineMs })),
      (e: unknown) => e instanceof VoyagerError && e.code === 'TIMEOUT',
    );
    const atDeadline = statSync(marker).size;
    assert.ok(atDeadline > 0, 'the child never ran, so this test proved nothing');
    await new Promise((r) => setTimeout(r, 1500));
    assert.equal(statSync(marker).size, atDeadline,
      'the child kept writing after the deadline — it was not killed');
  } finally {
    delete process.env['SESSIONFLOW_TEST_MARKER'];
  }
});

test('a non-zero exit becomes CLI_FAILED carrying the exit code', async () => {
  resetBridgeCache();
  await assert.rejects(
    () => runJson(['merge', 'x'], stub('stub-fail.mjs')),
    (e: unknown) =>
      e instanceof VoyagerError && e.code === 'CLI_FAILED' && /exit code 3/.test(e.message),
  );
});

test('a JSON failure envelope on stdout is preserved as CLI_FAILED detail', async () => {
  // R21: Core --json failures are machine-readable on stdout and may leave
  // stderr empty.  The bridge must not flatten that into a bare exit code.
  resetBridgeCache();
  await assert.rejects(
    () => runJson(['merge', 'x'], stub('stub-r21-json-error.mjs')),
    (e: unknown) =>
      e instanceof VoyagerError &&
      e.code === 'CLI_FAILED' &&
      /exit code 1/.test(e.message) &&
      /\[LEASE_HELD\] thread is leased to another holder/.test(e.detail ?? ''),
  );
});

test('the compatibility gate rejects an older bridge schema', () => {
  assert.throws(
    () => assertCompatible({
      name: 'sessionFlow', package: 'voyager', version: '0.0.1',
      schema_version: 0, ops: [], capabilities: [],
    }),
    (e: unknown) => e instanceof VoyagerError && e.code === 'INCOMPATIBLE',
  );
  assert.doesNotThrow(() => assertCompatible({
    name: 'sessionFlow', package: 'voyager', version: '9.9.9',
    schema_version: 1, ops: [], capabilities: [],
  }));
});

// --- integration against the installed core ---------------------------------

/**
 * A Python that can `import voyager`.  On a machine with several interpreters
 * only one has the package, so probe rather than assume.
 */
async function findPython(): Promise<string | null> {
  const candidates = [
    process.env['VOYAGER_PYTHON'],
    process.platform === 'win32' ? 'py' : undefined,
    'python',
    'python3',
  ].filter((c): c is string => typeof c === 'string' && c.length > 0);
  for (const c of candidates) {
    try {
      await execHermetic(c, ['-c', 'import voyager']);
      return c;
    } catch {
      // try the next interpreter
    }
  }
  return null;
}

const SEED = `
import sys
from pathlib import Path
from voyager.store import Store
from voyager.model import new_session, new_event
db = Path(sys.argv[1])
src = db.parent / "s.jsonl"
src.write_text("{}", encoding="utf-8")
st = Store(db)
s = new_session(id="codex:s1", provider="codex", native_session_id="s1",
                title="bridge demo", started_at=1000.0, updated_at=2000.0,
                cwd="E:/proj/demo", repo_root="E:/proj/demo", message_count=1,
                can_resume=True, resume_cmd="codex resume s1",
                metadata={}, raw_metadata={})
st.replace_session(s, [new_event(sid=s["id"], ts=1000.0, seq=0, kind="user",
                                 content="fix the evaluation pipeline")],
                   "codex", src)
tid = st.thread_create(repo_root="E:/proj/demo", title="bridge thread",
                       goal="finish the bridge")
st.thread_attach(tid, s["id"])
st.close()
print("seeded")
`;

/**
 * A second index for the six-tool contract: two sessions in one repo that are
 * not yet in any WorkThread (so `merge` has to create one), and two active
 * WorkThreads in another repo (so `current_work` has to report the ambiguity).
 * Timestamps are relative to now, because `recent` is a look-back window and
 * epoch-1970 fixtures would fall outside it.
 */
const SEED_TWO = `
import sys, time
from pathlib import Path
from voyager.store import Store
from voyager.model import new_session, new_event
db = Path(sys.argv[1])
src = db.parent / "s2.jsonl"
src.write_text("{}", encoding="utf-8")
st = Store(db)
now = time.time()

def put(sid, provider, repo, title, ts, text):
    s = new_session(id=sid, provider=provider, native_session_id=sid.split(":")[-1],
                    title=title, started_at=ts, updated_at=ts + 5,
                    cwd=repo, repo_root=repo, message_count=1, can_resume=True,
                    metadata={}, raw_metadata={})
    st.replace_session(s, [new_event(sid=sid, ts=ts, seq=0, kind="user",
                                     content=text)], provider, src)

put("codex:m1", "codex", "E:/proj/p93", "parser work", now - 4000,
    "implement the parser for the config file")
put("claude:m2", "claude", "E:/proj/p93", "parser review", now - 3000,
    "reviewed the parser: the boundary check is off by one")

for sid, provider, title, ts, text in (
        ("codex:a1", "codex", "Work A", now - 2000, "work on A"),
        ("claude:a2", "claude", "Work B", now - 1000, "work on B")):
    put(sid, provider, "E:/proj/ambig93", title, ts, text)
    tid = st.thread_create(repo_root="E:/proj/ambig93", title=title, goal=title)
    st.thread_attach(tid, sid)
    st.con.execute("UPDATE threads SET updated_at=? WHERE id=?", (ts, tid))
    st.con.commit()
st.close()
print("seeded")
`;

const python = await findPython();
provenPython = python;

/**
 * Where the merge tests put their bundles.
 *
 * `merge` defaults to `~/.voyager/bundles/` with a name made of the member list
 * and `int(time.time())`.  Left alone, that writes scratch into the developer's
 * real profile and gives two concurrent suites the same path — which is how a
 * `merge` read-back once came back empty.  An explicit `-o` under the suite's
 * temp dir makes both of those impossible.
 */
const bundleDir = makeTmpDir('dsh-sessionflow-bundles-');
const bundleOut = (name: string): string => join(bundleDir, name);

// A test must not scan the machine it runs on.  The core's freshness step
// (`_ensure_fresh`) runs a real incremental scan of every provider's session
// directory, which on a developer's machine means reading their actual Codex
// and Claude history — slow, and not this suite's business.  `merge` is a
// subcommand, so it takes that path; `VOYAGER_NO_SYNC` is the documented switch
// for exactly this (CLI --help and cli.py both say "tests, offline
// inspection").  Production never sets it, so nothing here weakens what ships.
const hadNoSync = process.env['VOYAGER_NO_SYNC'];
process.env['VOYAGER_NO_SYNC'] = '1';
after(() => {
  if (hadNoSync === undefined) delete process.env['VOYAGER_NO_SYNC'];
  else process.env['VOYAGER_NO_SYNC'] = hadNoSync;
});
// The two ways this can fail mean different things, and one of them is a bug in
// the harness rather than a missing dependency: an interpreter that has the
// package but cannot seed the index must not be reported as "no python with the
// voyager package", or the integration tests skip silently forever.
let seedProblem = 'no python with the voyager package';

async function seedIndex(prefix: string, script: string): Promise<string | null> {
  if (!python) return null;
  const db = join(makeTmpDir(prefix), 'index.db');
  try {
    await execHermetic(python, ['-c', script, db]);
    return db;
  } catch (e) {
    const detail = (e as { stderr?: string; message?: string });
    seedProblem = `${python} has the package, but seeding the index failed: ` +
      String(detail.stderr || detail.message || e).trim().split('\n').slice(-1)[0];
    return null;
  }
}

const seeded = await seedIndex('dsh-sessionflow-', SEED);
const integration = { skip: seeded === null ? seedProblem : false };

/**
 * Point the bridge at one seeded index the way an operator would.
 *
 * `api` ops take a `db` parameter, but a CLI subcommand like `merge` does not —
 * the index rides in `voyagerArgs`, which is also what makes P8's "a configured
 * core is authoritative" rule matter here.
 */
function coreFor(db: string): BridgeOptions {
  return { voyagerBin: python ?? 'python',
           voyagerArgs: ['-m', 'voyager.cli', '--db', db],
           timeoutMs: TEST_CALL_TIMEOUT_MS };
}

test('resolves the real core and reports its bridge schema', integration, async () => {
  resetBridgeCache();
  const info = await integrationInfo();
  assert.ok(info.schema_version >= 1, 'schema_version is a number');
  assert.equal(info.package, 'voyager');
  for (const op of ['search', 'current_work', 'continue_context', 'integration_info']) {
    assert.ok(info.ops.includes(op), `core exposes ${op}`);
  }
});

test('runJson returns parsed JSON from a real subcommand', integration, async () => {
  resetBridgeCache();
  const info = await runJson<{ schema_version: number }>(['integration-info']);
  assert.ok(info.schema_version >= 1);
});

test('search finds a seeded session and reports its excerpt', integration, async () => {
  resetBridgeCache();
  const r = await callOp<{ query: string; count: number; results: Array<{ id: string; excerpt: string }> }>(
    'search', { query: 'evaluation', db: seeded });
  assert.equal(r.count, 1);
  assert.equal(r.results[0]?.id, 'codex:s1');
  assert.match(r.results[0]?.excerpt ?? '', /evalua/);
});

test('search round-trips a CJK query without mangling it', integration, async () => {
  resetBridgeCache();
  const q = '这是绝对不存在的查询词zzz';
  const r = await callOp<{ query: string; count: number; results: unknown[] }>(
    'search', { query: q, db: seeded });
  assert.equal(r.query, q);
  assert.equal(r.count, 0);
  assert.deepEqual(r.results, []);
});

test('search honours a repo filter containing spaces', integration, async () => {
  resetBridgeCache();
  const r = await callOp<{ count: number; results: unknown[] }>(
    'search', { query: 'the', repo: 'C:/Program Files/no such repo', db: seeded });
  assert.equal(r.count, 0);
});

test('current_work returns the thread, members and a continuation', integration, async () => {
  resetBridgeCache();
  const r = await callOp<{
    has_thread: boolean; scope: string[];
    continuation?: { bundle?: string };
  }>('current_work', { repo: 'E:/proj/demo', db: seeded });
  assert.equal(r.has_thread, true);
  assert.deepEqual(r.scope, ['codex:s1']);
  assert.ok((r.continuation?.bundle ?? '').includes('evaluation'));
});

test('current_work for an unknown repo is empty, not an error', integration, async () => {
  resetBridgeCache();
  const r = await callOp<{ has_thread: boolean; scope: string[] }>(
    'current_work', { repo: 'Z:/definitely/not/a/repo/xyz', db: seeded });
  assert.equal(r.has_thread, false);
  assert.deepEqual(r.scope, []);
});

test('continue_context by session ref returns the compiled bundle', integration, async () => {
  resetBridgeCache();
  const r = await callOp<{ bundle?: string; scope?: string[]; error?: string }>(
    'continue_context', { session_refs: ['codex:s1'], db: seeded });
  assert.deepEqual(r.scope, ['codex:s1']);
  assert.ok((r.bundle ?? '').includes('evaluation'));
});

test('continue_context with no sessions is a clear error, not a crash', integration, async () => {
  resetBridgeCache();
  const empty = join(makeTmpDir('dsh-sessionflow-empty-'), 'index.db');
  const r = await callOp<{ error?: string }>(
    'continue_context', { db: empty });
  assert.match(r.error ?? '', /no sessions/);
});

// --- P9.3: the remaining tool contracts, against a real core -----------------
//
// `search`, `current_work` and `continue_context` are covered above.  These
// close the gap on `recent`, `session` and `merge` — the last of which was
// asserted for argument forwarding but never actually run against a core.

const seededTwo = await seedIndex('dsh-sessionflow-two-', SEED_TWO);
const integrationTwo = { skip: seededTwo === null ? seedProblem : false };

test('recent returns the index overview for the repo', integrationTwo, async () => {
  resetBridgeCache();
  const ov = await callOp<{
    stats: { sessions: number; by_provider: Record<string, number> };
    recent_sessions: Array<{ id: string }>;
  }>('overview', { repo: 'E:/proj/p93', hours: 24, limit: 20, db: seededTwo });
  assert.equal(ov.stats.sessions, 4);
  assert.deepEqual(Object.keys(ov.stats.by_provider).sort(), ['claude', 'codex']);
  const ids = ov.recent_sessions.map((s) => s.id).sort();
  assert.deepEqual(ids, ['claude:m2', 'codex:m1']);
});

test('recent on a repo with no history is empty, not an error', integrationTwo, async () => {
  resetBridgeCache();
  const ov = await callOp<{ recent_sessions: unknown[] }>(
    'overview', { repo: 'Z:/nothing/here', hours: 24, limit: 20, db: seededTwo });
  assert.deepEqual(ov.recent_sessions, []);
});

test('session returns one session as a bundle', integrationTwo, async () => {
  resetBridgeCache();
  // `bundle_preview` answers with the compiled bundle; the scope it used is
  // echoed by `continue_context`, not here.
  const r = await callOp<{ bundle?: string; estimated_tokens?: number }>(
    'bundle_preview', { session_refs: ['codex:m1'], db: seededTwo });
  assert.ok((r.bundle ?? '').includes('parser'));
  assert.ok((r.estimated_tokens ?? 0) > 0);
});

test('session for an unknown id is a clear error, not a crash', integrationTwo, async () => {
  resetBridgeCache();
  const r = await callOp<{ error?: string; bundle?: string }>(
    'bundle_preview', { session_refs: ['codex:no-such-session-xyz'], db: seededTwo });
  assert.match(r.error ?? '', /session not found/);
  assert.equal(r.bundle, undefined);
});

test('merge is callable and synthesizes both sessions', integrationTwo, async () => {
  resetBridgeCache();
  const r = await runJson<{
    action: string; thread_id: string | null; context: string;
    member_count: number | null; error: string | null;
  }>(['merge', 'codex:m1', 'claude:m2',
      '--goal', 'finish the parser boundary check',
      '--thread-title', 'parser work',
      '-o', bundleOut('merge-callable.md')], coreFor(seededTwo));
  assert.equal(r.error, null);
  assert.equal(r.member_count, 2);
  assert.ok(r.thread_id, 'merge must persist a WorkThread');
  // both sources survive into the synthesized context, with provenance
  assert.ok(r.context.includes('codex:m1'), 'codex source missing');
  assert.ok(r.context.includes('claude:m2'), 'claude source missing');
  assert.ok(r.context.includes('off by one'), 'the review finding was dropped');
});

test('merge output is stable for the same input', integrationTwo, async () => {
  resetBridgeCache();
  const args = ['merge', 'codex:m1', 'claude:m2', '--goal', 'g', '--thread-title', 't',
                '-o', bundleOut('merge-stable.md')];
  const a = await runJson<{ context: string; thread_id: string | null }>(args, coreFor(seededTwo));
  const b = await runJson<{ context: string; thread_id: string | null }>(args, coreFor(seededTwo));
  assert.equal(a.thread_id, b.thread_id, 're-merging the same members must not fork a thread');
  assert.equal(a.context, b.context, 'the synthesized context must be deterministic');
});

test('merge rejects an unknown session instead of merging what it found', integrationTwo, async () => {
  resetBridgeCache();
  let failed = false;
  try {
    const r = await runJson<{ error?: string | null; member_count?: number | null }>(
      ['merge', 'codex:m1', 'codex:definitely-not-a-session',
       '-o', bundleOut('merge-unknown.md')], coreFor(seededTwo));
    failed = Boolean(r.error) || r.member_count !== 2;
  } catch {
    failed = true;
  }
  assert.ok(failed, 'a merge naming a session that does not exist must not silently succeed');
});

// --- test isolation ---------------------------------------------------------
//
// The integration tests spawn the real core as a child, and a child inherits
// this process's environment.  The core resolves `~/.voyager/bundles/` from
// `Path.home()`, so with the developer's real home in place these tests wrote
// bundles into their profile.  `tests/isolate.ts` is what stops that; the two
// tests below are what prove it still does.

/** Names in the developer's real bundles directory, or null if absent. */
function snapshotRealBundles(): string[] | null {
  if (!REAL_HOME) return null;
  try {
    return readdirSync(join(REAL_HOME, '.voyager', 'bundles')).sort();
  } catch {
    return null;
  }
}

test('the suite runs against a throwaway home', () => {
  assert.ok(TEST_HOME.length > 0, 'isolate.ts did not create a temp home');
  assert.ok(isIsolated(),
    'HOME/USERPROFILE still point at the real profile: every spawned core ' +
    'would read and write the developer\'s own data');
});

test('APPDATA is left alone, and that is deliberate', () => {
  // Redirecting it makes Python resolve a different user site-packages, where
  // the core is not installed, so every spawned core dies with
  // `No module named 'voyager'` and nineteen integration tests skip silently.
  // `%APPDATA%` is read (never written) by one place in the product -- kiro
  // session discovery -- and these tests never scan.  Pinned here so the
  // decision is visible rather than looking like an oversight.
  assert.ok(appdataIsShared(),
    'APPDATA was redirected; if interpreter discovery still works this comment ' +
    'is stale and the redirection can be reinstated -- verify before changing');
});

test('a merge using the DEFAULT output path cannot reach the real profile',
  integrationTwo, async () => {
    // Deliberately no `-o`: the whole point is to exercise the core's own
    // default, which is the path that leaked.  With `-o` this test would pass
    // whether or not the redirection worked.
    resetBridgeCache();
    const before = snapshotRealBundles();
    const r = await runJson<{ context: string }>(
      ['merge', 'codex:m1', 'claude:m2', '--goal', 'isolation check',
       '--thread-title', 'isolation check'], coreFor(seededTwo));
    assert.ok((r.context ?? '').length > 0, 'the merge produced no context');
    assert.deepEqual(snapshotRealBundles(), before,
      'a merge wrote into the developer\'s real ~/.voyager/bundles/');
  });

test('current_work passes the ambiguity fields through', integrationTwo, async () => {
  resetBridgeCache();
  const r = await callOp<{
    thread_ambiguous?: boolean;
    thread_candidates?: Array<{ id: string; title: string }>;
    thread_default_reason?: string;
    thread?: { title: string };
  }>('current_work', { repo: 'E:/proj/ambig93', db: seededTwo });
  assert.equal(r.thread_ambiguous, true, 'two active threads must be reported as ambiguous');
  assert.deepEqual((r.thread_candidates ?? []).map((c) => c.title), ['Work B', 'Work A']);
  assert.equal(r.thread?.title, 'Work B', 'the default is the most recently active');
  assert.match(r.thread_default_reason ?? '', /not a choice/);
});

test('current_work stays quiet when a repo has exactly one thread', integrationTwo, async () => {
  resetBridgeCache();
  const r = await callOp<{ thread_ambiguous?: boolean; thread_candidates?: unknown[] }>(
    'current_work', { repo: 'E:/proj/p93', db: seededTwo });
  assert.equal(r.thread_ambiguous, undefined);
  assert.equal(r.thread_candidates, undefined);
});

test('the install hint pins the released core that has the seventh op', () => {
  // readme-consistency.test.ts already requires both READMEs to pin v1.5.0:
  // the seventh tool (evidence_verify) only exists from that release.  A user
  // who hits "core not found" sees CORE_INSTALL_HINT, not the README, so it
  // must pin the same tag.  Pointing at the older compatibility baseline
  // (a bare commit) installed a core with nine ops and broke that tool.
  const pins = [...CORE_INSTALL_HINT.matchAll(/sessionFlow\.git@([^\s"]+)/g)]
    .map((m) => m[1]);
  assert.ok(pins.length > 0, 'the install hint must contain a copyable install command');
  assert.deepEqual(pins, ['v1.5.0'],
    'the install hint must pin the same v1.5.0 tag the READMEs do, not a raw commit');
});
