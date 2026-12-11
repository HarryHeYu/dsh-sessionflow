// R30 stub core: returns a test-supplied additive payload verbatim and records
// the exact op/params sent by the plugin. Used to prove the plugin is a thin
// pass-through, never a second planner.
import { appendFileSync, readFileSync } from 'node:fs';

const argv = process.argv.slice(2);

function record(line) {
  const file = process.env['SESSIONFLOW_R30_RECORD'];
  if (!file) return;
  try {
    appendFileSync(file, line + '\n');
  } catch {
    // scratch dir may already be gone
  }
}

function reply(result) {
  process.stdout.write(JSON.stringify({ id: 1, result }));
}

if (argv[0] === 'integration-info') {
  process.stdout.write(JSON.stringify({
    name: 'sessionFlow',
    package: 'voyager',
    version: '0.0.0-r30-stub',
    schema_version: 1,
    ops: [],
    capabilities: [],
  }));
} else if (argv[0] === 'api') {
  let buf = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (chunk) => { buf += chunk; });
  process.stdin.on('end', () => {
    let req = {};
    try {
      req = JSON.parse(buf.trim() || '{}');
    } catch {
      // the bridge contract test owns BAD_JSON; this stub only needs the req
    }
    record(`${req.op}|${JSON.stringify(req.params ?? {})}`);
    const resultFile = process.env['SESSIONFLOW_R30_RESULT_FILE'];
    const result = resultFile
      ? JSON.parse(readFileSync(resultFile, 'utf8'))
      : {};
    reply(result);
  });
} else {
  record(`${argv[0]}|${JSON.stringify(argv)}`);
  process.stdout.write(JSON.stringify({ error: null }));
}
