/**
 * The Voyager bridge — the one place this plugin talks to the sessionFlow core.
 *
 * Two rules from the plugin contract are enforced here, not by convention:
 *
 *  * **argv arrays only.** Arguments go to `spawn` as an array; no shell string
 *    is ever built, so a query containing `;`, `"` or a CJK phrase is data, not
 *    syntax.
 *  * **no second implementation.** Every call targets a command that already
 *    exists in the core (`voyager api` for reads, `voyager merge` for the one
 *    write). The plugin never reads session files, indexes, or compiles
 *    context itself.
 *
 * Every failure is a typed {@link VoyagerError} with an actionable message, so
 * a tool can surface *why* continuity is unavailable instead of an empty list.
 */

import { spawn } from 'node:child_process';

/** Bridge schema this plugin was written against (`integration-info.schema_version`). */
export const REQUIRED_SCHEMA_VERSION = 1;

/**
 * The sessionFlow core this plugin's release was verified against, as a git ref.
 *
 * The core is not on PyPI (the `voyager` name there belongs to an unrelated
 * library), but it does publish git tags such as `v1.5.0`.  This commit is the
 * *oldest* core the bridge can drive: it is the compatibility floor behind
 * `assertCompatible`'s schema check, not the install target.  See
 * {@link RELEASED_CORE_TAG} for the tag users should actually install.
 */
export const REQUIRED_CORE_REF = 'f2a6445';

/**
 * The released core tag to put in the copyable install command.  This is
 * deliberately the release, not {@link REQUIRED_CORE_REF}: that commit is the
 * *oldest* core the bridge can drive (the compatibility baseline asserted by
 * `assertCompatible`), while the seventh tool (`evidence_verify`) only exists
 * from v1.5.0.  Telling a user with no core to install the baseline would give
 * them a nine-op core and a silently broken seventh tool.  Both READMEs and
 * `tests/readme-consistency.test.ts` pin this same tag; keep them in step.
 */
export const RELEASED_CORE_TAG = 'v1.9.0';

/**
 * The one-line install for a user who does not have the core.  Non-editable and
 * tag-pinned on purpose: `pip install -e .` after a `git clone` is a developer
 * path, and it is also what makes the install unreproducible.
 *
 * Since Core v1.8.1 the distribution is named `sessionflow` (the import package
 * and CLI stay `voyager`).  `voyager[all] @ git+…` is rejected by modern pip
 * with "inconsistent name" and falls through to the unrelated PyPI `voyager`,
 * so the requirement must use the distribution name.
 */
export const CORE_INSTALL_HINT =
  `Install it with the version this plugin was tested against:\n` +
  `    python -m pip install "sessionflow[all] @ ` +
  `git+https://github.com/HarryHeYu/sessionFlow.git@${RELEASED_CORE_TAG}"\n` +
  `Then run \`voyager scan\` to build the index. (The distribution is named ` +
  `\`sessionflow\`; the import package and CLI stay \`voyager\`, and a bare ` +
  `\`pip install voyager\` would install an unrelated library -- always keep ` +
  `the \`@ git+…\` part.)`;

/**
 * The first Core release whose `integration_info` advertises the param-level
 * capability tokens. A refusal names it so the caller is sent to a Core that
 * will honour the parameter. This is not {@link RELEASED_CORE_TAG}: that is
 * the install pin and it moves on its own schedule.
 */
export const FIRST_CORE_WITH_CAPABILITY_TOKENS = 'v1.9.0';

const DEFAULT_TIMEOUT_MS = 20_000;

/**
 * The discovery probe spawns an interpreter and loads a package, which costs
 * far more than a call on an already-resolved command.  It therefore gets its
 * own floor: a short per-call deadline must not make discovery fail.
 *
 * It is deliberately patient.  The probe runs **once per process** and its
 * result is cached, so waiting longer costs one startup and nothing else —
 * whereas failing it tells the user their core is not installed while it is
 * sitting on PATH, which is the worst answer this module can give.  A loaded
 * machine (a full test matrix, a cold page cache, a parallel build) can take
 * far longer than a quiet one to start Python and import the package; 15 s was
 * measured to be too tight under that load.
 */
const PROBE_TIMEOUT_MS = 60_000;

/** The version/capability probe the core returns. */
export interface IntegrationInfo {
  name: string;
  package: string;
  version: string;
  schema_version: number;
  ops: string[];
  capabilities: string[];
}

export type VoyagerErrorCode =
  | 'VOYAGER_NOT_FOUND'
  | 'TIMEOUT'
  | 'NO_OUTPUT'
  | 'BAD_JSON'
  | 'OP_ERROR'
  | 'CLI_FAILED'
  | 'INCOMPATIBLE';

export class VoyagerError extends Error {
  readonly code: VoyagerErrorCode;
  readonly detail: string | undefined;

  constructor(code: VoyagerErrorCode, message: string, detail?: string) {
    super(message);
    this.name = 'VoyagerError';
    this.code = code;
    this.detail = detail;
  }
}

/** A resolved way to invoke the core: `<command> <prefixArgs...> <args...>`. */
export interface VoyagerCommand {
  command: string;
  prefixArgs: string[];
}

export interface BridgeOptions {
  /** Explicit executable (plugin config `voyagerBin`, else `$VOYAGER_BIN`). */
  voyagerBin?: string;
  /**
   * Leading arguments for {@link voyagerBin}.  Lets a caller point at a script
   * runner (`node /path/to/voyager.js`) instead of a single executable.
   */
  voyagerArgs?: string[];
  /** Python interpreter for the `python -m voyager.cli` fallback. */
  python?: string;
  /** Per-call deadline in milliseconds. */
  timeoutMs?: number;
  /** Working directory for the child (defaults to the DSH workspace). */
  cwd?: string;
}

interface RunResult {
  stdout: string;
  stderr: string;
  code: number | null;
}

/** The discovered command is stable per configuration, so probe once — but the
 *  cache is keyed on the configuration, not global: two callers with different
 *  `voyagerBin` must not silently share the first one's answer. */
let cachedKey: string | null = null;
let cachedCommand: VoyagerCommand | null = null;
let cachedInfo: IntegrationInfo | null = null;
let cachedInfoKey: string | null = null;
/** The resolution currently running, so concurrent callers share one probe. */
let inFlight: Promise<VoyagerCommand> | null = null;
let inFlightKey: string | null = null;

/** Reset the process-wide caches (tests). */
export function resetBridgeCache(): void {
  cachedKey = null;
  cachedCommand = null;
  cachedInfo = null;
  cachedInfoKey = null;
  inFlight = null;
  inFlightKey = null;
}

function cacheKey(opts: BridgeOptions): string {
  return JSON.stringify([
    opts.voyagerBin ?? process.env['VOYAGER_BIN'] ?? null,
    opts.voyagerArgs ?? null,
    opts.python ?? process.env['VOYAGER_PYTHON'] ?? null,
  ]);
}

function candidates(opts: BridgeOptions): VoyagerCommand[] {
  const out: VoyagerCommand[] = [];
  const bin = opts.voyagerBin ?? process.env['VOYAGER_BIN'];
  if (bin) out.push({ command: bin, prefixArgs: [...(opts.voyagerArgs ?? [])] });
  out.push({ command: 'voyager', prefixArgs: [] });
  if (process.platform === 'win32') {
    // A Python console-script install puts `voyager.exe` on PATH; the npm shim
    // is `voyager.cmd`, which cannot be spawned without a shell, so it is
    // deliberately not a candidate.
    out.push({ command: 'voyager.exe', prefixArgs: [] });
  }
  const python = opts.python ?? process.env['VOYAGER_PYTHON'];
  if (python) {
    out.push({ command: python, prefixArgs: ['-m', 'voyager.cli'] });
  }
  if (process.platform === 'win32') {
    // The Windows Python launcher picks the registered default interpreter,
    // which is the one a normal `pip install voyager` used.
    out.push({ command: 'py', prefixArgs: ['-m', 'voyager.cli'] });
  }
  out.push({ command: 'python', prefixArgs: ['-m', 'voyager.cli'] });
  out.push({ command: 'python3', prefixArgs: ['-m', 'voyager.cli'] });
  return out;
}

function run(cmd: VoyagerCommand, args: string[], opts: BridgeOptions,
             stdin?: string): Promise<RunResult> {
  return new Promise<RunResult>((resolve, reject) => {
    const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    let child;
    try {
      child = spawn(cmd.command, [...cmd.prefixArgs, ...args], {
        cwd: opts.cwd,
        windowsHide: true,
        shell: false,
        stdio: ['pipe', 'pipe', 'pipe'],
      });
    } catch (e) {
      const enoent = (e as NodeJS.ErrnoException)?.code === 'ENOENT';
      reject(new VoyagerError(enoent ? 'VOYAGER_NOT_FOUND' : 'CLI_FAILED',
        `could not start '${cmd.command}': ${String(e)}`));
      return;
    }

    let stdout = '';
    let stderr = '';
    let settled = false;
    const finish = (fn: () => void): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn();
    };
    const timer = setTimeout(() => {
      try { child.kill(); } catch { /* already gone */ }
      finish(() => reject(new VoyagerError('TIMEOUT',
        `\`${cmd.command} ${[...cmd.prefixArgs, ...args].join(' ')}\` exceeded ${timeoutMs}ms`)));
    }, timeoutMs);

    child.stdout?.setEncoding('utf8');
    child.stderr?.setEncoding('utf8');
    child.stdout?.on('data', (d: string) => { stdout += d; });
    child.stderr?.on('data', (d: string) => { stderr += d; });
    child.on('error', (e: NodeJS.ErrnoException) => {
      finish(() => reject(e.code === 'ENOENT'
        ? new VoyagerError('VOYAGER_NOT_FOUND', `'${cmd.command}' is not on PATH`)
        : new VoyagerError('CLI_FAILED', `'${cmd.command}' failed: ${e.message}`)));
    });
    child.on('close', (code: number | null) => {
      finish(() => resolve({ stdout, stderr, code }));
    });

    if (child.stdin) {
      if (stdin !== undefined) child.stdin.write(stdin);
      child.stdin.end();
    }
  });
}

/**
 * Why one candidate command could not be used.
 *
 * `found` carries the distinction the resolver needs: `true` means "this
 * command exists and answered, and the plugin refused it" (bridge schema too
 * old, or no `schema_version` at all); `false` means "this command could not be
 * run at all".  Without it the resolver only knows that every candidate failed,
 * and reports "not installed" to a user who plainly has a core installed.
 */
export interface ProbeFailure {
  ok: false;
  reason: string;
  found: boolean;
  /** The bridge error code behind this rejection; optional for older callers. */
  code?: VoyagerErrorCode;
}

export type ProbeResult = { ok: true } | ProbeFailure;

/**
 * Prove one candidate works.  Returns `{ ok: true }` when it does, otherwise a
 * {@link ProbeFailure} explaining *why* it was rejected, so the caller can name
 * the real problem instead of saying "not found".
 */
async function probe(cmd: VoyagerCommand, opts: BridgeOptions): Promise<ProbeResult> {
  const shown = [cmd.command, ...cmd.prefixArgs].join(' ');
  let result: RunResult;
  try {
    result = await run(cmd, ['integration-info', '--json'],
      { ...opts, timeoutMs: Math.max(opts.timeoutMs ?? PROBE_TIMEOUT_MS, PROBE_TIMEOUT_MS) });
  } catch (e) {
    // V04: a missing executable, a failed spawn and a timeout are different
    // diagnoses. Never flatten them into one "could not be started or timed
    // out" string; run() has already classified the cause.
    const code: VoyagerErrorCode = e instanceof VoyagerError ? e.code : 'CLI_FAILED';
    const message = e instanceof Error ? e.message : String(e);
    return {
      ok: false, found: false, code,
      reason: `[${code}] \`${shown}\` could not be used: ${message}`,
    };
  }
  const { stdout, stderr, code } = result;
  if (code !== 0) {
    const why = (stderr.trim().split(/\r?\n/).find((l) => l.trim().length > 0) ?? '').slice(0, 200);
    return {
      ok: false, found: false, code: 'CLI_FAILED',
      reason: `[CLI_FAILED] \`${shown} integration-info\` exited ${code}${why ? `: ${why}` : ''}`,
    };
  }

  let info: IntegrationInfo;
  try {
    info = JSON.parse(stdout.trim()) as IntegrationInfo;
  } catch {
    const excerpt = stdout.trim().slice(0, 200) || '(empty)';
    // The program was found and exited 0. This is a protocol/configuration
    // failure, so found=true: the old catch reported VOYAGER_NOT_FOUND and
    // told a user with a working core to install it again.
    return {
      ok: false, found: true, code: 'BAD_JSON',
      reason: `[BAD_JSON] \`${shown}\` answered non-JSON: ${excerpt}`,
    };
  }
  if (!info || typeof info !== 'object') {
    return {
      ok: false, found: true, code: 'BAD_JSON',
      reason: `[BAD_JSON] \`${shown}\` answered JSON that is not an object`,
    };
  }
  // A core that answers but is too old must NOT be selected: caching it would
  // pin the whole process to a binary every tool then rejects.
  if (typeof info.schema_version !== 'number') {
    return {
      ok: false, found: true, code: 'INCOMPATIBLE',
      reason: `[INCOMPATIBLE] \`${shown}\` answered without a schema_version`,
    };
  }
  if (info.schema_version < REQUIRED_SCHEMA_VERSION) {
    return {
      ok: false, found: true, code: 'INCOMPATIBLE',
      reason: `[INCOMPATIBLE] \`${shown}\` reports bridge schema ${info.schema_version}, ` +
              `but this plugin needs ${REQUIRED_SCHEMA_VERSION}`,
    };
  }
  return { ok: true };
}

/** The operator explicitly named a core (plugin config, else `$VOYAGER_BIN`). */
function configuredBin(opts: BridgeOptions): string | undefined {
  return opts.voyagerBin ?? process.env['VOYAGER_BIN'];
}

/**
 * Find a working core, or explain precisely why none was found.
 *
 * Candidate order: the configured executable, `voyager` (and `voyager.exe` on
 * Windows), then `py`/`python`/`python3` running `-m voyager.cli`.  Each
 * candidate is proven with the version probe, so a shim that starts but cannot
 * answer is skipped rather than used — which matters on a machine with several
 * Python installs, where only one of them has the package.
 *
 * A **configured** executable is authoritative: if it fails the probe this
 * throws instead of falling through to a PATH candidate.  The fallback is not
 * harmless — `voyagerArgs` carries the index (`--db`), so answering from
 * another install means reporting a different set of sessions as *this*
 * project's history, which is worse than an error.  Unset `voyagerBin` to opt
 * back into PATH discovery.
 */
export async function resolveVoyager(opts: BridgeOptions = {}): Promise<VoyagerCommand> {
  const key = cacheKey(opts);
  if (cachedCommand && cachedKey === key) return cachedCommand;

  // A probe is only cached once it has *finished*, so without this every
  // concurrent caller starts its own: DSH can issue several tool calls in one
  // turn and each one resolves, which would spawn an interpreter per call to
  // answer the same question.  Sharing the in-flight promise also means a
  // failure is reported to all of them identically rather than some succeeding
  // on a later probe.
  if (inFlight && inFlightKey === key) return inFlight;

  const pending = resolveVoyagerUncached(opts, key);
  inFlight = pending;
  inFlightKey = key;
  try {
    return await pending;
  } finally {
    if (inFlight === pending) {
      inFlight = null;
      inFlightKey = null;
    }
  }
}

async function resolveVoyagerUncached(opts: BridgeOptions,
                                      key: string): Promise<VoyagerCommand> {
  const bin = configuredBin(opts);
  const [first, ...rest] = candidates(opts);
  if (first === undefined) {
    // `candidates()` always returns the PATH chain, so this is unreachable —
    // it exists so the type checker can see `first` is defined.
    throw new VoyagerError('VOYAGER_NOT_FOUND', 'no candidate command to probe');
  }
  const firstProbe = await probe(first, opts);
  if (firstProbe.ok) {
    cachedCommand = first;
    cachedKey = key;
    return first;
  }
  if (bin) {
    // An explicit `voyagerBin` was named and it did not work.  Report *which*
    // problem it is, and do not silently fall back to another core: the one on
    // PATH may index a different database, so "it works now" would be a lie.
    // A core that answered and was refused for its schema is a version problem,
    // not a missing one.
    if (firstProbe.found) {
      throw new VoyagerError('INCOMPATIBLE',
        `the configured sessionFlow/Voyager core cannot be used: ${firstProbe.reason}`,
        CORE_INSTALL_HINT);
    }
    throw new VoyagerError('VOYAGER_NOT_FOUND',
      `the configured sessionFlow/Voyager executable does not work: ${firstProbe.reason}`,
      `Refusing to fall back to another \`voyager\` on PATH: it may index ` +
      `different sessions than the one you configured. Fix the path, or ` +
      `remove \`voyagerBin\` (and \`VOYAGER_BIN\`) to let the plugin discover ` +
      `the core from PATH.`);
  }

  const failures: ProbeFailure[] = [firstProbe];
  for (const cmd of rest) {
    const r = await probe(cmd, opts);
    if (r.ok) {
      cachedCommand = cmd;
      cachedKey = key;
      return cmd;
    }
    failures.push(r);
  }
  throw unresolvableCoreError(failures);
}

/**
 * Every candidate failed.  Say which it was: a core that *exists* but the plugin
 * refuses is a version problem with a different fix, and telling that user
 * "not installed" sends them to reinstall something they already have.
 *
 * Exported so the classification is unit-testable: the candidate list cannot
 * carry a fake core without a shell on Windows, which would leave the branch
 * untested except through a real install.
 */
export function unresolvableCoreError(failures: ProbeFailure[]): VoyagerError {
  // Keep every candidate's classification visible in BOTH terminal branches.
  // An operator with a broken-but-present core gets INCOMPATIBLE; one with no
  // core gets VOYAGER_NOT_FOUND.  Either way the diagnostic must still show
  // which candidate timed out, which failed to spawn, which answered bad JSON
  // -- flattening them into one sentence sends people to the wrong fix.
  const tried = failures.map((f) => {
    if (!f.code) return f.reason;
    const tag = `[${f.code}]`;
    return f.reason.startsWith(tag) ? f.reason : `${tag} ${f.reason}`;
  }).join('; ');
  const present = failures.find((f) => f.found);
  if (present) {
    return new VoyagerError('INCOMPATIBLE',
      `a sessionFlow/Voyager core was found but this plugin cannot use it: ${present.reason}`,
      `What was tried: ${tried}\n\n` +
      `This plugin needs bridge schema ${REQUIRED_SCHEMA_VERSION} or newer. ` +
      `Update the core to a compatible commit and reinstall:\n` +
      `    python -m pip install --upgrade "sessionflow[all] @ ` +
      `git+https://github.com/HarryHeYu/sessionFlow.git@${RELEASED_CORE_TAG}"\n` +
      `Then run \`voyager doctor\` to confirm the bridge schema it reports.`);
  }
  // Nothing was found.  The install hint comes last on purpose: the most common
  // reason for this message on a machine where the user *did* follow the install
  // command is that they ran it inside a virtualenv, whose `Scripts` (Windows)
  // or `bin` (POSIX) directory is not on PATH -- so the console script exists
  // but is invisible, and so is that venv's Python.  Telling that user to
  // install again is wrong, so the two causes are separated and each gets its
  // own fix.
  return new VoyagerError('VOYAGER_NOT_FOUND',
    'sessionFlow/Voyager is not reachable from this DSH process. Either it is ' +
    'not installed, or it is installed where this process cannot see it.',
    `What was tried: ${tried}\n\n` +
    `If you installed it into a virtualenv and that venv is not active here, ` +
    `the console script is in <venv>/Scripts (Windows) or <venv>/bin (POSIX), ` +
    `which is not on this process's PATH. Point at it directly:\n` +
    `    VOYAGER_BIN=/full/path/to/voyager\n` +
    `or activate the venv before starting DSH.\n\n` +
    `If it really is not installed:\n${CORE_INSTALL_HINT}`);
}

/**
 * One read op over the core's stdio JSON-lines API (`voyager api`).
 *
 * The request is a single line; the child answers with a single line and then
 * exits when stdin closes, so there is no long-lived process to babysit.
 */
export async function callOp<T>(op: string, params: Record<string, unknown>,
                                opts: BridgeOptions = {}): Promise<T> {
  const cmd = await resolveVoyager(opts);
  const { stdout, stderr, code } = await run(cmd, ['api'], opts,
    JSON.stringify({ id: 1, op, params }) + '\n');
  // V05: the core reports an op-level error in the JSON `error` field and
  // still exits 0 (cmd_api always returns 0). A non-zero exit alongside a
  // syntactically valid answer can only come from a broken wrapper or a
  // dying process; accepting it would hide the failure from the caller.
  // Check before parsing so the exit code is not lost in a BAD_JSON path.
  if (code !== 0) {
    throw new VoyagerError('CLI_FAILED',
      `\`voyager api ${op}\` failed with exit code ${code}`,
      stderr.slice(0, 400));
  }
  const line = stdout.split(/\r?\n/).find((l) => l.trim().length > 0);
  if (line === undefined) {
    throw new VoyagerError('NO_OUTPUT',
      `the core returned nothing for '${op}'`, stderr.slice(0, 400));
  }
  let payload: { result?: unknown; error?: unknown };
  try {
    payload = JSON.parse(line) as { result?: unknown; error?: unknown };
  } catch {
    throw new VoyagerError('BAD_JSON',
      `the core returned non-JSON for '${op}'`, line.slice(0, 400));
  }
  if (payload.error) {
    throw new VoyagerError('OP_ERROR', String(payload.error));
  }
  return payload.result as T;
}

/** Options for {@link runJson}. */
export interface RunJsonOptions {
  /**
   * The caller already placed `--json` itself, so it must not be appended.
   *
   * Needed because the append happens at the END of argv, and a caller that
   * uses the `--` separator to protect positional values loses every flag
   * after it: `merge a --goal=g -- a:1 --json` parses as
   * `sessions=['a:1','--json'], json=False`, silently.  A caller in that shape
   * therefore puts `--json` before the separator and says so here.
   */
  jsonAlreadySet?: boolean;
}

/** Run a core subcommand that emits JSON on stdout (`--json` is appended). */
export async function runJson<T>(argv: string[], opts: BridgeOptions = {},
                                 runOpts: RunJsonOptions = {}): Promise<T> {
  const cmd = await resolveVoyager(opts);
  const full = runOpts.jsonAlreadySet ? [...argv] : [...argv, '--json'];
  const { stdout, stderr, code } = await run(cmd, full, opts);
  if (code !== 0) {
    // R21 Core --json failures are machine-readable on stdout and may leave
    // stderr empty.  Prefer that envelope for the detail, but keep the
    // existing CLI_FAILED mapping and the stderr fallback for older cores.
    let detail = '';
    try {
      const payload = JSON.parse(stdout) as {
        error?: unknown;
        error_code?: unknown;
      };
      if (payload && typeof payload.error === 'string') {
        const tag = typeof payload.error_code === 'string'
          ? `[${payload.error_code}] `
          : '';
        detail = `${tag}${payload.error}`.slice(0, 400);
      }
    } catch {
      // Non-JSON stdout is unchanged: fall back to stderr below.
    }
    if (!detail) detail = stderr.slice(0, 400);
    throw new VoyagerError('CLI_FAILED',
      `\`voyager ${argv.join(' ')}\` failed with exit code ${code}`,
      detail);
  }
  try {
    return JSON.parse(stdout) as T;
  } catch {
    throw new VoyagerError('BAD_JSON',
      `\`voyager ${argv.join(' ')}\` did not return JSON`, stdout.slice(0, 400));
  }
}

/** The core's version/capability probe, cached per configuration. */
export async function integrationInfo(opts: BridgeOptions = {}): Promise<IntegrationInfo> {
  const key = cacheKey(opts);
  if (cachedInfo && cachedInfoKey === key) return cachedInfo;
  const info = await runJson<IntegrationInfo>(['integration-info'], opts);
  cachedInfo = info;
  cachedInfoKey = key;
  return info;
}

/** Fail clearly when the core is older than the bridge this plugin drives. */
export function assertCompatible(info: IntegrationInfo): void {
  if (info.schema_version < REQUIRED_SCHEMA_VERSION) {
    throw new VoyagerError('INCOMPATIBLE',
      `sessionFlow bridge schema ${info.schema_version} is older than the ` +
      `${REQUIRED_SCHEMA_VERSION} this plugin needs. Update the core to ` +
      `${REQUIRED_CORE_REF} or newer:`, CORE_INSTALL_HINT);
  }
}

/**
 * Refuse an optional parameter the core does not advertise.
 *
 * `integration_info.capabilities` keeps the op list and adds param-level tokens
 * for optional parameters (`continue_context.delta`, `current_work.delta`,
 * `search.thread_id`).  An older core simply omits the tokens; sending the
 * parameter anyway would surface a raw Python "unexpected keyword argument"
 * string, so the plugin checks first and names the missing capability.
 */
export async function requireCapability(
  capability: string,
  what: string,
  opts: BridgeOptions = {},
): Promise<void> {
  const info = await integrationInfo(opts);
  const caps = Array.isArray(info.capabilities) ? info.capabilities : [];
  if (!caps.includes(capability)) {
    // Name the first release that has the parameter. Reusing CORE_INSTALL_HINT
    // would be wrong whenever the install pin lags behind that release: it
    // would send the caller to a Core that fails this same check again.
    throw new VoyagerError('INCOMPATIBLE',
      `the sessionFlow core does not support ${what}: it does not advertise ` +
      `the '${capability}' capability.`,
      `This optional parameter needs sessionFlow Core ` +
      `${FIRST_CORE_WITH_CAPABILITY_TOKENS} or newer. Upgrade the Core, or ` +
      `omit the parameter and keep the normal behaviour.`);
  }
}
