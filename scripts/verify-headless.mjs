import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

const run = args => execFileSync(process.execPath, args, { stdio: 'inherit' });
const hash = path => createHash('sha256').update(readFileSync(path)).digest('hex');
const lock = readFileSync('package-lock.json', 'utf8');
const { packages } = JSON.parse(lock);
for (const key of ['node_modules/esbuild', 'node_modules/vite/node_modules/esbuild', 'node_modules/rollup']) {
  const native = packages[key].optionalDependencies;
  for (const target of ['darwin-arm64', 'darwin-x64', 'linux-x64', 'linux-arm64', 'win32-x64', 'win32-arm64']) {
    const name = Object.keys(native).find(name => name.includes(target));
    const scope = key.startsWith('node_modules/vite/') ? 'node_modules/vite/node_modules/' : 'node_modules/';
    if (!name || packages[scope + name]?.version !== native[name]) throw new Error('Missing locked native dependency for ' + target + ' in ' + key);
  }
}
const npm = process.env.npm_execpath;
if (!npm) throw new Error('Run through npm run verify:headless.');
run([npm, 'test']);
const parent = resolve(tmpdir());
const scratch = mkdtempSync(join(parent, 'navgenome-headless-'));
try {
  run([npm, 'run', 'build', '--', '--outDir', join(scratch, 'dist')]);
  const a = join(scratch, 'benchmark-a.json');
  const b = join(scratch, 'benchmark-b.json');
  for (const file of [a, b]) run(['--import', 'tsx', 'scripts/benchmark-controller.ts', '--layouts', '2', '--output', file]);
  if (hash(a) !== hash(b)) throw new Error('Repeated report bytes differ.');
  run(['--import', 'tsx', 'scripts/benchmark-controller.ts', '--verify', a]);
  const controller = join(scratch, 'battery-controller.json');
  run(['--import', 'tsx', 'scripts/robust-train.ts', '--population', '2', '--generations', '1', '--steps', '60',
    '--battery', '0.1', '--procedural-count', '0', '--max-evaluations', '16', '--output', join(scratch, 'battery-training.json'),
    '--champion-output', controller]);
  const depleted = join(scratch, 'battery-benchmark.json');
  run(['--import', 'tsx', 'scripts/benchmark-controller.ts', '--controller', controller, '--layouts', '1', '--output', depleted]);
  const batteryReport = JSON.parse(readFileSync(depleted, 'utf8'));
  const outcomes = Object.values(batteryReport.rows[0].results);
  if (outcomes.length !== 3 || !outcomes.every(result => result.terminationReason === 'battery' && result.energyRemaining === 0
    && result.energyUsed === 0.1 && result.steps < result.maxSteps)) throw new Error('Expected three battery-limited completed episodes.');
  run(['--import', 'tsx', 'scripts/benchmark-controller.ts', '--verify', depleted]);
  if (readFileSync('package-lock.json', 'utf8') !== lock) throw new Error('Frozen lockfile changed during verification.');
  console.log('Verified ' + process.platform + '/' + process.arch + ' Node ' + process.version + ' V8 ' + process.versions.v8 + ' report SHA-256 ' + hash(a));
} finally {
  if (dirname(resolve(scratch)) === parent) rmSync(scratch, { recursive: true, force: true });
}
