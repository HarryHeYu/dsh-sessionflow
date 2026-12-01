// R21 compatibility fixture: a Core that reports CLI failures as a
// machine-readable JSON envelope on stdout and leaves stderr empty.
const argv = process.argv.slice(2);

if (argv[0] === 'integration-info') {
  process.stdout.write(JSON.stringify({
    name: 'sessionFlow',
    package: 'voyager',
    version: '1.6.3-r21-fixture',
    schema_version: 1,
    ops: ['integration_info'],
    capabilities: [],
  }));
  process.exitCode = 0;
} else {
  process.stdout.write(JSON.stringify({
    ok: false,
    error: 'thread is leased to another holder',
    error_code: 'LEASE_HELD',
    details: { thread_id: 't-r21' },
  }, null, 2));
  process.exitCode = 1;
}
