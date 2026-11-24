import { execFileSync, fork } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

const npm = process.env.npm_execpath;
if (!npm) throw new Error('Run through npm run verify:browser.');
const parent = resolve(tmpdir());
const scratch = mkdtempSync(join(parent, 'navgenome-browser-'));
const dist = join(scratch, 'dist');
let server;
let passed = false;
try {
  execFileSync(process.execPath, [npm, 'run', 'build', '--', '--base=/navgenome/', '--outDir', dist], { stdio: 'inherit' });
  server = fork('scripts/serve-static.mjs', ['--base', '/navgenome/', '--port', '0', '--directory', dist]);
  const timeout = AbortSignal.timeout(10_000);
  const [url] = await once(server, 'message', { signal: timeout });
  execFileSync(process.execPath, ['node_modules/@playwright/test/cli.js', 'test', ...process.argv.slice(2)], {
    stdio: 'inherit',
    env: { ...process.env, NAVGENOME_BROWSER_URL: url, NAVGENOME_BROWSER_OUTPUT: join(scratch, 'test-results') },
  });
  passed = true;
} finally {
  if (server && server.exitCode === null && server.signalCode === null) {
    const exited = once(server, 'exit');
    server.kill();
    await exited;
  }
  if (passed && dirname(resolve(scratch)) === parent) rmSync(scratch, { recursive: true, force: true });
  else console.error('Browser verification artifacts: ' + scratch);
}
