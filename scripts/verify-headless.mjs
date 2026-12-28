import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

const run = args => execFileSync(process.execPath, args, { stdio: 'inherit' });
const hash = path => createHash('sha256').update(readFileSync(path)).digest('hex');
const jsonCli = (script, args) => JSON.parse(execFileSync(process.execPath, ['--import', 'tsx', 'scripts/' + script + '.ts', ...args],
  { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], maxBuffer: 2 * 1024 * 1024 }));

function verifyMissions(scratch) {
  const cli = args => jsonCli('mission', args);
  const fixture = JSON.parse(readFileSync('docs/fixtures/mission-outcomes.json', 'utf8'));
  assert.equal(new Set(fixture.cases.filter(row => row.recommended && row.status === 'completed').map(row => row.assignment)).size, 6);
  assert.ok(fixture.cases.some(row => row.reason === 'battery' && !row.recommended));
  for (const [index, row] of fixture.cases.entries()) {
    const file = join(scratch, 'mission-' + index + '.json');
    const args = ['run', row.assignment];
    if (row.seed !== null) args.push('--seed', String(row.seed));
    if (!row.recommended) {
      const blueprint = join(scratch, 'design-' + index + '.json');
      writeFileSync(blueprint, JSON.stringify(row.blueprint));
      args.push('--blueprint', blueprint);
    }
    const result = cli([...args, '--out', file]);
    for (const field of ['status', 'reason', 'summary', 'events']) assert.deepEqual(result[field], row[field], row.assignment + ' ' + field);
    for (const field of ['steps', 'collisions', 'dwellTicks']) assert.equal(result.measurements[field], row.measurements[field]);
    for (const field of ['x', 'y', 'heading', 'energyUsed', 'energyRemaining', 'distanceTraveled']) {
      assert.ok(Math.abs(result.measurements[field] - row.measurements[field]) <= 1e-7, row.assignment + ' ' + field);
    }
    const report = JSON.parse(readFileSync(file, 'utf8'));
    assert.deepEqual(report.deployment.blueprint, row.blueprint);
    assert.equal(report.deployment.plan.scenarioId, row.scenarioId);
    assert.equal(report.engineVersion, fixture.engineVersion);
    assert.equal(report.deployment.controller.kind, fixture.controller);
    assert.equal(cli(['replay', file]).comparison, 'exact');
    if (row.recommended && ['supply-run','power-outage'].includes(row.assignment)) {
      const trace = join(scratch, row.assignment + '-trace.json');
      const capture = jsonCli('mission-trace', ['capture', file, '--out', trace]);
      assert.equal(capture.terminal.comparison, 'exact');
      assert.equal(capture.ticks, row.measurements.steps);
      const matched = jsonCli('mission-trace', ['compare', trace]);
      assert.equal(matched.comparison, 'exact');
      assert.equal(matched.terminal.discreteAgreement, true);
      assert.equal(matched.firstDifference, null);
    }
    const retry = join(scratch, 'mission-retry-' + index + '.json');
    cli([...args, '--out', retry]);
    assert.equal(hash(file), hash(retry), row.assignment + ' retry changed report bytes');
  }
  console.log('Mission CLI verified ' + fixture.cases.length + ' measured cases, exact replays and byte-identical retries.');
}
function verifyMissionTraining(scratch) {
  const file = join(scratch, 'mission-trained-controller.json');
  const training = args => jsonCli('mission-train', args);
  const result = training(['train','unfamiliar-territory','--seed','42','--genetic-seed','1','--out',file]);
  assert.ok(result.champion > result.initial, 'The selected measured training preset must beat the initial generation winner.');
  assert.ok(result.evaluation.includes('failed'), 'The example must preserve evaluation failures.');
  const checked = training(['verify',file]);
  assert.equal(checked.comparison, 'exact');
  assert.deepEqual(checked.recomputedCounts, checked.recordedCounts);
  const index = String(result.evaluation.indexOf('failed'));
  const replay = training(['replay',file,'--group','evaluation','--case',index]);
  assert.equal(replay.comparison, 'exact');
  assert.equal(replay.recomputed.status, 'failed');
  const deployed = join(scratch, 'trained-deployment.json');
  jsonCli('mission',['run','unfamiliar-territory','--seed','42','--controller',file,'--out',deployed]);
  const attempt = JSON.parse(readFileSync(deployed,'utf8'));
  assert.equal(attempt.deployment.controller.training.format, 'navgenome-mission-controller');
  assert.equal(jsonCli('mission',['replay',deployed]).comparison, 'exact');
  const collection = join(scratch, 'personal-garage.json');
  const ids = jsonCli('personal', ['collect','--attempt',deployed,'--controller',file,'--out',collection]);
  const catalog = jsonCli('personal', ['inspect',collection]);
  assert.equal(catalog.controllers[0].origin, 'imported');
  assert.equal(catalog.attempts[0].id, ids.attemptId);
  assert.equal(catalog.investigations.length, 0);
  assert.equal(jsonCli('personal', ['replay',collection,'--attempt',ids.attemptId]).comparison, 'exact');
  assert.equal(jsonCli('personal', ['verify-controller',collection,'--controller',ids.controllerId]).comparison, 'exact');
  const mutation = join(scratch, 'mutation-lesson.json');
  jsonCli('academy', ['run','mutation','--mutation-seed','7','--out',mutation]);
  const checkedMutation = jsonCli('academy', ['verify',mutation,'--regenerate-mutation']);
  assert.equal(checkedMutation.flights.length, 3);
  assert.ok(checkedMutation.flights.every(f => f.comparison === 'exact'));
  assert.equal(checkedMutation.mutationRegeneration.comparison, 'exact');
  console.log('Personal collection checked without awarding credit. Frozen flight, full training and seeded mutation verified independently.');
  console.log('Mission-trained controller verified. ' + result.initial + ' → ' + result.champion + ', ' + result.counts.ticks + ' ticks.');
}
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
run(['--import', 'tsx', 'scripts/verify-discover.ts']);
const parent = resolve(tmpdir());
const scratch = mkdtempSync(join(parent, 'navgenome-headless-'));
try {
  run([npm, 'run', 'build', '--', '--outDir', join(scratch, 'dist')]);
  const replay = jsonCli('experiment', ['--controller', 'public/examples/generalist-controller.json',
    '--course','slalom','--steps','60']);
  assert.equal(replay.robot.maxSteps, 60);
  assert.equal(replay.result.maxSteps, 60);
  assert.equal(replay.result.steps, 60);
  const a = join(scratch, 'benchmark-a.json');
  const b = join(scratch, 'benchmark-b.json');
  for (const file of [a, b]) run(['--import', 'tsx', 'scripts/benchmark-controller.ts', '--layouts', '2', '--output', file]);
  if (hash(a) !== hash(b)) throw new Error('Repeated report bytes differ.');
  run(['--import', 'tsx', 'scripts/benchmark-controller.ts', '--verify', a]);
  const controller = join(scratch, 'battery-controller.json');
  run(['--import', 'tsx', 'scripts/robust-train.ts', '--population', '2', '--generations', '1', '--steps', '60',
    '--battery', '0.1', '--procedural-count', '0', '--max-evaluations', '32', '--output', join(scratch, 'battery-training.json'),
    '--champion-output', controller]);
  const depleted = join(scratch, 'battery-benchmark.json');
  run(['--import', 'tsx', 'scripts/benchmark-controller.ts', '--controller', controller, '--layouts', '1', '--output', depleted]);
  const batteryReport = JSON.parse(readFileSync(depleted, 'utf8'));
  const outcomes = Object.values(batteryReport.rows[0].results);
  if (outcomes.length !== 3 || !outcomes.every(result => result.terminationReason === 'battery' && result.energyRemaining === 0
    && result.energyUsed === 0.1 && result.steps < result.maxSteps)) throw new Error('Expected three battery-limited completed episodes.');
  run(['--import', 'tsx', 'scripts/benchmark-controller.ts', '--verify', depleted]);
  verifyMissions(scratch);
  verifyMissionTraining(scratch);
  if (readFileSync('package-lock.json', 'utf8') !== lock) throw new Error('Frozen lockfile changed during verification.');
  console.log('Verified ' + process.platform + '/' + process.arch + ' Node ' + process.version + ' V8 ' + process.versions.v8 + ' report SHA-256 ' + hash(a));
} finally {
  if (dirname(resolve(scratch)) === parent) rmSync(scratch, { recursive: true, force: true });
}
