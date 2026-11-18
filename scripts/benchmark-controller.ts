import { mkdir, open, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { BenchmarkRunner, MAX_REPORT_BYTES, createBenchmarkPlan, createBenchmarkReport, parseBenchmarkReport, type BenchmarkReport } from '../src/benchmark/Benchmark';
import { diagnoseReplay } from '../src/benchmark/ReplayDiagnostic';
import { parseImport } from '../src/experiments/ExperimentStorage';

const help = 'NavGenome controller benchmark\n\n'
  + 'npm run benchmark -- [--controller FILE] [--seed 42] [--difficulty medium] [--layouts 3] [--output FILE]\n'
  + 'npm run benchmark -- --verify REPORT [--allow-roundoff]\n\n'
  + 'Evaluates three policies on 1–8 procedural layouts. Defaults to the bundled controller.\n'
  + 'Writes JSON to stdout, or to --output. --verify reruns the completed prefix with recorded action seeds\n'
  + 'and exits nonzero on any difference by default. --allow-roundoff allows up to 1e-7 in continuous metrics\n'
  + 'when all discrete outcomes match. Generated suites are exploratory.\n';

async function readBounded(path: string, limit: number): Promise<string> {
  const handle = await open(path, 'r');
  try {
    const data = Buffer.alloc(limit + 1);
    let size = 0;
    while (size < data.length) {
      const { bytesRead } = await handle.read(data, size, data.length - size, null);
      if (bytesRead === 0) break;
      size += bytesRead;
    }
    if (size > limit) throw new Error('Input file exceeds its size limit.');
    return data.toString('utf8', 0, size);
  } finally {
    await handle.close();
  }
}

async function main() {
  const { values } = parseArgs({ options: {
    help: { type: 'boolean', short: 'h' }, controller: { type: 'string' }, seed: { type: 'string' },
    difficulty: { type: 'string' }, layouts: { type: 'string' }, output: { type: 'string' }, verify: { type: 'string' },
    'allow-roundoff': { type: 'boolean' },
  } });
  if (values.help) { process.stdout.write(help); return; }
  if (values.verify !== undefined) {
    if (Object.keys(values).some(key => key !== 'verify' && key !== 'allow-roundoff')) {
      throw new Error('--verify uses only the frozen report settings.');
    }
    let report: BenchmarkReport;
    try {
      report = await parseBenchmarkReport(await readBounded(values.verify, MAX_REPORT_BYTES));
    } catch (cause) {
      const reason = cause instanceof Error ? cause.message : String(cause);
      console.log(JSON.stringify({ comparison: 'incompatible', reason, verified: false, accepted: false }));
      process.exitCode = 1;
      return;
    }
    const runner = new BenchmarkRunner(report.plan, report.rows.length);
    while (!runner.done) runner.advance(256);
    const diagnosis = diagnoseReplay(report, { plan: runner.plan, rows: runner.rows() });
    const exact = diagnosis.comparison === 'exact';
    const accepted = exact || (values['allow-roundoff'] === true && diagnosis.comparison === 'within-roundoff');
    console.log(JSON.stringify({ ...diagnosis, verified: exact, accepted,
      completedLayouts: report.rows.length, status: report.status, integrity: report.integrity, node: process.version, v8: process.versions.v8 }));
    if (!accepted) process.exitCode = 1;
    return;
  }

  if (values['allow-roundoff']) throw new Error('--allow-roundoff requires --verify.');
  const difficulty = values.difficulty ?? 'medium';
  if (difficulty !== 'easy' && difficulty !== 'medium' && difficulty !== 'hard') throw new Error('Difficulty must be easy, medium, or hard.');
  const seed = values.seed ?? '42';
  const layouts = values.layouts ?? '3';
  if (!/^\d+$/.test(seed) || !/^\d+$/.test(layouts)) throw new Error('Seed and layout count must be unsigned integers.');
  const source = values.controller ?? 'public/examples/generalist-controller.json';
  const input = parseImport(await readBounded(source, 5_000_000));
  const controller = input.format === 'navgenome-controller' ? input : input.champion;
  if (!controller) throw new Error('This experiment contains no controller.');
  const runner = new BenchmarkRunner(createBenchmarkPlan(controller, Number(seed), difficulty, Number(layouts)));
  while (!runner.done) runner.advance(256);
  const report = await createBenchmarkReport(runner.plan, runner.rows(), 'complete');
  const json = JSON.stringify(report, null, 2) + '\n';
  if (values.output !== undefined) {
    const output = resolve(values.output);
    if (output.toLowerCase() === resolve(source).toLowerCase()) throw new Error('Output must differ from the controller input.');
    await mkdir(dirname(output), { recursive: true });
    await writeFile(output, json, 'utf8');
    console.error('Wrote ' + output);
  } else process.stdout.write(json);
}

main().catch((error: unknown) => {
  console.error('NavGenome benchmark: ' + (error instanceof Error ? error.message : String(error)));
  process.exitCode = 1;
});
