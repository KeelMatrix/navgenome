// Run the same installed bundle in Node and Chromium. --source can point at
// an extracted Git revision, so the original numeric failure remains reproducible.
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { runInNewContext } from 'node:vm';
import { build } from 'esbuild';
import { chromium } from 'playwright';
import { compareTraces } from '../src/missions/DiagnosticTrace.ts';

const { values } = parseArgs({ options: { source: { type: 'string', default: '.' } } });
const source = resolve(values.source);
const bundle = await build({ stdin: { resolveDir: source, contents: `
  import { createMissionPlan } from './src/missions/Plan';
  import { freezeDeployment, MissionRunner } from './src/missions/MissionRunner';
  export function sample(id, runtime) {
    const plan = createMissionPlan(id);
    const runner = new MissionRunner(freezeDeployment(plan,plan.recommended));
    const samples = [];
    for (let tick = 1; tick <= plan.maxSteps && runner.status === 'running'; tick++) {
      const {observation} = runner.snapshot(), before = runner.progress;
      runner.advance(1);
      const {state:post} = runner.snapshot(), after = runner.progress;
      samples.push({tick, stage:before.index, dwellBefore:before.dwellTicks, observation,
        action:{leftWheel:post.leftWheel,rightWheel:post.rightWheel}, post, stageAfter:after.index,
        dwellAfter:after.dwellTicks,cargoAfter:after.cargo,events:after.events.slice(before.events.length)});
    }
    return {format:'navgenome-mission-trace',version:1,runtime,report:runner.report(),samples};
  }` }, bundle:true, format:'iife', globalName:'curvedReference', target:'es2022', write:false });
const code = bundle.outputFiles[0].text;
const api = runInNewContext(code+';curvedReference',{structuredClone});
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.addScriptTag({content:code});
  const cdp = await page.context().newCDPSession(page);
  const version = await cdp.send('Browser.getVersion');
  const runtime = { runtime:version.product,engine:'V8 '+version.jsVersion,platform:process.platform+'/'+process.arch };
  const cases=[];
  for (const id of ['supply-run','power-outage']) {
    const node = api.sample(id,{runtime:'Node '+process.version,engine:'V8 '+process.versions.v8,platform:process.platform+'/'+process.arch});
    const chromiumTrace = await page.evaluate(([id,env]) => curvedReference.sample(id,env),[id,runtime]);
    cases.push({id,coreEngine:node.report.coreEngine,events:node.report.events,
      ...compareTraces(node,chromiumTrace)});
  }
  console.log(JSON.stringify({cases},null,2));
} finally { await browser.close(); }
