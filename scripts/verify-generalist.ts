import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseController } from '../src/experiments/ExperimentStorage';
import { parseRobustReport, scientificResultsHash } from '../src/robust/RobustReport';

const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const bundled = parseController(read('public/examples/generalist-controller.json'));
const scratch = mkdtempSync(join(tmpdir(), 'navgenome-generalist-'));
try {
  const reportPath = join(scratch, 'report.json');
  const controllerPath = join(scratch, 'controller.json');
  execFileSync(process.execPath, [
    '--import', 'tsx', 'scripts/robust-train.ts',
    '--seed', '42', '--generations', '12', '--population', '40', '--difficulty', 'medium',
    '--output', reportPath, '--champion-output', controllerPath,
  ], { stdio: ['ignore', 'ignore', 'inherit'] });
  const report = parseRobustReport(read(reportPath));
  const regenerated = parseController(read(controllerPath));
  const hash = scientificResultsHash(report);
  assert.equal(hash, bundled.training.provenance?.reportHash, 'Regenerated scientific hash differs from bundled provenance');
  assert.deepEqual(regenerated.genome, bundled.genome, 'Regenerated champion weights differ from bundled weights');
  assert.deepEqual(regenerated, bundled, 'Regenerated controller metadata differs from the bundled controller');
  console.log(`Generalist training reproduced the bundled controller and scientific hash ${hash}.`);
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
