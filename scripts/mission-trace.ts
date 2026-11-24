import { parseArgs } from 'node:util';
import { MAX_TRACE_BYTES, compareTraces, traceMission } from '../src/missions/DiagnosticTrace';
import { MAX_MISSION_REPORT_BYTES, diagnoseMissionReplay, parseMissionReport } from '../src/missions/Evidence';
import { parseTrace } from '../src/missions/TraceFile';
import { readBounded, writeNewJson } from './mission-files';

const runtime = { runtime: 'Node ' + process.version, engine: 'V8 ' + process.versions.v8, platform: process.platform + '/' + process.arch };
async function main() {
  const { positionals, values } = parseArgs({ allowPositionals: true, options: { out: { type: 'string' }, 'allow-roundoff': { type: 'boolean' } } });
  const [command,path] = positionals;
  if (positionals.length !== 2 || !path) throw new Error('Use capture <attempt.json> --out <new-trace.json> or compare <trace.json> [--allow-roundoff].');
  if (command === 'capture' && values.out) {
    const attempt = parseMissionReport(await readBounded(path, MAX_MISSION_REPORT_BYTES));
    const trace = traceMission(attempt,runtime);
    await writeNewJson(values.out,trace);
    const terminal = diagnoseMissionReplay(attempt,trace.report);
    console.log(JSON.stringify({ file: values.out, ticks: trace.samples.length, coreEngine: trace.report.coreEngine, runtime, terminal }));
    if (terminal.comparison !== 'exact' && !(values['allow-roundoff'] && terminal.comparison === 'within-roundoff')) process.exitCode = 1;
    return;
  }
  if (command !== 'compare' || values.out) throw new Error('Use compare <trace.json> [--allow-roundoff].');
  const recorded = parseTrace(await readBounded(path,MAX_TRACE_BYTES));
  const recomputed = traceMission(recorded.report,runtime);
  const result = compareTraces(recorded,recomputed);
  console.log(JSON.stringify(result));
  if (result.comparison !== 'exact' && !(values['allow-roundoff'] && result.comparison === 'within-roundoff')) process.exitCode = 1;
}
main().catch((cause: unknown) => { console.error(cause instanceof Error ? cause.message : String(cause)); process.exitCode = 1; });
