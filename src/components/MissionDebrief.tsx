import { Download, Play, RotateCcw } from 'lucide-react';
import { useState } from 'react';
import { MissionTraceInspector } from './MissionTraceInspector';
import { downloadJson } from '../experiments/ExperimentStorage';
import type { CampaignSession } from '../missions/CampaignStorage';
import { compareMissionDesigns, missionComparisonFile } from '../missions/Evidence';
import { ENGINE_VERSION } from '../robust/CompletedEpisode';
import type { MissionReport } from '../missions/MissionRunner';
import { describeRun, measuredDifference } from '../missions/RunExplanation';

function nextExperiment(report: MissionReport) {
  switch (report.reason) {
    case 'objectives': return 'Save this run, then change one part and retry the same route to compare time and energy.';
    case 'battery': return report.deployment.blueprint.battery === 'extended' || (report.deployment.plan.energyLimit ?? Infinity) <= report.deployment.robot.batteryCapacity
      ? 'Keep the route and try a lower-draw scanner or motor. Compare the energy used at the last completed target.'
      : 'Retry this route with a larger battery and compare how far the robot gets.';
    case 'step-budget': return report.measurements.collisions > 0
      ? 'Inspect a contact step to see the wheel commands and the robot’s position.'
      : 'Inspect the last step to see where the robot was and which target it was trying to reach.';
    case 'cancelled': case 'interrupted': return 'Retry the same setup to measure a complete run.';
  }
}

function resultTitle(report: MissionReport) {
  if (report.status === 'completed') return report.deployment.mode === 'practice' ? 'Practice complete' : 'Mission complete';
  if (report.status === 'failed') return report.deployment.mode === 'practice' ? 'Practice ended' : 'Mission failed';
  return report.status === 'cancelled' ? 'Attempt cancelled' : 'Attempt interrupted';
}

export function saveAttempt(report: MissionReport) {
  downloadJson(report, 'navgenome-' + report.deployment.plan.id + '-' + report.status + '.json');
}

export function MissionDebrief({ report, source }: { report: MissionReport; source: string }) {
  const [inspecting, setInspecting] = useState<MissionReport | null>(null);
  const { deployment: d, measurements: m, summary } = report;
  return <section className={'mission-debrief mission-card ' + report.status} aria-label="Mission debrief">
    <div className="mission-heading"><div><span className="mission-kicker">{source}</span><h2>{resultTitle(report)}</h2></div>
      <button className="button" onClick={() => saveAttempt(report)}><Download size={14}/> Download attempt</button></div>
    <p><strong>{d.plan.title} · {d.blueprint.name}</strong> · {d.controller.kind === 'reactive' ? 'Built-in reactive driver' : d.controller.kind === 'neural' ? 'Trained neural driver' : 'Manual practice'}</p>
    {report.coreEngine !== ENGINE_VERSION && <p className="mission-warning">Historical measurement · {report.coreEngine}. This run used an earlier physics engine.</p>}
    <p>{describeRun(report)}</p>
    <p><strong>Try next.</strong> {nextExperiment(report)}</p>
    {report.reason === 'battery' && d.controller.kind === 'neural' && <p>A hardware revision needs a controller trained on that configuration. The built-in reactive driver can test both designs.</p>}
    <dl className="mission-stats">
      <div><dt>Objectives</dt><dd>{summary.completedObjectives} / {summary.totalObjectives}</dd></div>
      <div><dt>Simulated time</dt><dd>{summary.elapsedSeconds.toFixed(2)} s</dd></div>
      <div><dt>Energy units used / left</dt><dd>{m.energyUsed.toFixed(2)} / {m.energyRemaining.toFixed(2)}</dd></div>
      <div><dt>Contact steps</dt><dd>{m.collisions}</dd></div>
      <div><dt>Campaign score</dt><dd>{summary.score ?? 'Unscored'}</dd></div>
    </dl>
    <details><summary>Run details and target times</summary>
    <p>{d.plan.scenarioId} · {report.coreEngine} · mission engine v{report.engineVersion} · {report.format} v{report.version} · {m.steps} / {d.plan.maxSteps} ticks · {m.energyUsed.toFixed(3)} EU used · {d.controller.kind} · {d.mode}</p>
    <ol className="mission-checks">{d.plan.objectives.map(o => {
      const event = report.events.find(e => e.objectiveId === o.id);
      return <li key={o.id}>{o.label}<strong>{event ? 'Done · tick ' + event.tick : 'Remaining'}</strong></li>;
    })}</ol></details>
    <button className="button" aria-expanded={inspecting === report} onClick={() => setInspecting(inspecting === report ? null : report)}>{inspecting === report ? 'Close tick inspector' : 'Inspect run ticks'}</button>
    {inspecting === report && <MissionTraceInspector report={report}/>}
  </section>;
}

const number = (value: number) => value.toFixed(2);
export function MissionComparisonDetails({ left, right }: { left: MissionReport; right: MissionReport }) {
  const c = compareMissionDesigns(left, right);
  const heading = c.versions.status === 'incompatible' ? 'Incompatible engines or evidence versions' :
    c.differences.length ? 'Comparison conditions differ' : c.versions.status === 'historical' ? 'Matching historical conditions' : 'Same scenario, controller, mode and mission budgets';
  return <div className="mission-differences">
    <strong>{heading}</strong>
    {c.differences.map(note => <p key={note}>{note}</p>)}
    {c.versions.status === 'current' && <p>{measuredDifference(left, right, 'Run B', 'Run A')}</p>}
    <details><summary>Scenario, budget and controller details</summary>
    {[left, right].map((r, i) => {
      const { plan, controller, mode } = r.deployment;
      return <p key={i}>{i ? 'B' : 'A'} · {r.coreEngine} · mission engine v{r.engineVersion} · {r.format} v{r.version} · {plan.scenarioId} · {plan.maxSteps} ticks · {plan.energyLimit ?? 'pack'} EU limit · {controller.kind} · {mode}
        {controller.kind === 'neural' && <> · network {controller.architecture.inputs} → {controller.architecture.hidden} → {controller.architecture.outputs} · {controller.training?.champion.id ?? 'external genome'}</>}</p>;
    })}</details>
    {c.provenanceDiffers && <p>Controller training provenance differs. The export includes the original evidence supplied for each flight.</p>}
    {c.parts.length ? <ul>{c.parts.map(p => <li key={p.part}>{p.part} · {p.before} → {p.after}</li>)}</ul> : <p>Both attempts used the same components and finish.</p>}
    {c.derived.length > 0 && <details><summary>Derived configuration changes</summary><ul>{c.derived.map(p => <li key={p.field}>{p.field} · {String(p.before)} → {String(p.after)}</li>)}</ul></details>}
    <button className="button" onClick={() => downloadJson(missionComparisonFile(left, right), 'navgenome-design-comparison.json')}><Download size={14}/> Download comparison</button>
  </div>;
}
export function MissionComparison({ campaign, disabled, update, replay, retry }: {
  campaign: CampaignSession; disabled: boolean; update: () => void;
  replay: (report: MissionReport) => void; retry: (report: MissionReport) => void;
}) {
  const data = campaign.data;
  const entries = data.attempts.filter(a => a.report.status === 'failed' || a.report.status === 'completed');
  if (!entries.length) return null;
  const [left, right] = data.slots.map(id => entries.find(a => a.id === id)?.report);
  return <section className="mission-card"><h2>Compare attempts</h2>
    <div className="mission-pair">{([0, 1] as const).map((slot) => {
      const label = slot === 0 ? 'A' : 'B';
      const entry = slot === 0 ? left : right;
      return <div key={slot}><label>Attempt {label}<select disabled={disabled} value={data.slots[slot] ?? ''} onChange={e => { campaign.pin(slot, e.target.value || null); update(); }}>
        <option value="">Select an attempt</option>
        {entries.map(a => <option key={a.id} value={a.id}>{a.report.deployment.plan.title} · {a.report.deployment.blueprint.name} · {a.report.status} · {a.id.slice(0, 6)}</option>)}
      </select></label>{entry && <>
        <p>{entry.deployment.plan.scenarioId} · {entry.deployment.controller.kind} · {entry.deployment.mode}</p>
        <p><strong>{entry.status}</strong> · {entry.summary.completedObjectives}/{entry.summary.totalObjectives} objectives · {number(entry.summary.elapsedSeconds)} s · {number(entry.measurements.energyUsed)} EU used · {entry.measurements.collisions} contacts · {entry.summary.score ?? 'No'} points</p>
        <div className="mission-actions"><button className="button" disabled={disabled} onClick={() => replay(entry)}><Play size={13}/> Replay {label}</button>
          <button className="button" disabled={disabled} onClick={() => retry(entry)}><RotateCcw size={13}/> Retry {label}</button></div>
      </>}</div>;
    })}</div>
    {left && right && <MissionComparisonDetails left={left} right={right}/>}
  </section>;
}
