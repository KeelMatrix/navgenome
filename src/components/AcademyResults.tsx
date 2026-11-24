import { useState, type ReactNode } from 'react';
import { academyEarned, activityKind, type AcademyOutcome, type FlightObservation } from '../academy/Academy';
import { mutationEvidence } from '../academy/AcademyEvidence';
import { lessonExplanation } from '../academy/LessonExplanation';
import { describeRun } from '../missions/RunExplanation';
import { lidarRayAngles } from '../sensors/LidarSensor';
import { MissionComparisonDetails } from './MissionDebrief';
import { PersonalReplay } from './PersonalReplay';

function scannerReport(o:AcademyOutcome, index:number) {
  const { blueprint,robot }=o.reports[index].deployment;
  const bearings=lidarRayAngles(0,robot.lidarCount,robot.lidarFov);
  const spacing=(bearings[1]-bearings[0])*180/Math.PI;
  return blueprint.rays+' rays · '+spacing.toFixed(1)+'° apart · '+(360-blueprint.fov)+'° outside the fan';
}

interface Props {
  outcome: AcademyOutcome;
  observed?: FlightObservation[];
  archived: boolean;
  active?: boolean;
  actions?: ReactNode;
  previous?: AcademyOutcome | null;
}

export function AcademyResults({ outcome, observed, archived, active = true, actions, previous }: Props) {
  const [selection, setSelection] = useState<{ outcome: AcademyOutcome; index: number } | null>(null);
  const index = selection?.outcome === outcome ? selection.index : outcome.reports.length - 1;
  const report = outcome.reports[index];
  const mutation = mutationEvidence(outcome);
  const challenge = activityKind(outcome.activity) === 'challenge';
  const explanation = lessonExplanation(outcome);
  const prior = previous?.activity === outcome.activity ? previous.reports[index] : undefined;
  return <section className="mission-card academy-results" aria-label="Run results">
    <header><h2 tabIndex={-1}>{archived ? 'Saved comparison' : 'Run results'}</h2>
      <b>{challenge ? (academyEarned(outcome) ? 'Challenge target met' : 'Challenge target missed') : archived ? 'Recorded measurements' : 'Measured here'}</b></header>
    <p><strong>{outcome.labels[index]}.</strong> {describeRun(report)}</p>
    <p>{explanation.comparison}</p>
    {mutation && <p>The seeded mutation changed {mutation.changed.length} of {mutation.parent.length} weights. The parent and offspring ran on the same robot and field.</p>}
    <p><strong>Try next.</strong> {explanation.next}</p>
    {actions}
    {outcome.reports.length > 1 && <label className="garage-field">Run to review<select value={index} onChange={e => setSelection({outcome, index:Number(e.target.value)})}>
      {outcome.labels.map((label,i) => <option value={i} key={label}>{label} · {outcome.reports[i].status}</option>)}
    </select></label>}
    <PersonalReplay key={index} report={report} active={active} trainingSuccess={outcome.activity==='generalization' && index===1 && outcome.reports[0].status==='completed'}/>
    {prior && <section className="personal-compare"><h3>{archived ? 'Compared with the previous saved result in this activity' : 'Compared with your earlier run'}</h3>
      <MissionComparisonDetails left={prior} right={report}/></section>}
    <details><summary>Measurements and technical details</summary>
      <div className="academy-cases">{outcome.reports.map((r,i) => {
        const reading=observed?.[i];
        const {blueprint,controller,plan}=r.deployment;
        return <article key={outcome.labels[i]}><div className="academy-case-title"><h3>{outcome.labels[i]}</h3><span>{r.status}</span></div>
          <p>{blueprint.name} · {blueprint.chassis} body · {blueprint.motor} motor · {blueprint.rays} rays across {blueprint.fov}° · {blueprint.battery} pack</p>
          <p>{plan.scenarioId} · {controller.kind} · {r.coreEngine} · mission engine v{r.engineVersion} · {r.format} v{r.version}</p>
          <dl><div><dt>Objectives</dt><dd>{r.summary.completedObjectives}/{r.summary.totalObjectives}</dd></div>
            <div><dt>Time</dt><dd>{r.summary.elapsedSeconds.toFixed(2)} s · {r.measurements.steps} ticks</dd></div>
            <div><dt>Energy used</dt><dd>{r.measurements.energyUsed.toFixed(3)} EU</dd></div>
            <div><dt>Contact steps</dt><dd>{r.measurements.collisions}</dd></div>
            <div><dt>Distance</dt><dd>{r.measurements.distanceTraveled.toFixed(1)} u</dd></div>
            {challenge && <div><dt>Campaign score</dt><dd>{r.summary.score}</dd></div>}</dl>
          <p>{r.events.filter(e=>e.objectiveId).map(e=>e.objectiveId+' at '+e.tick).join(' · ') || 'No objective transition.'}</p>
          {outcome.activity==='scan' && <p>{scannerReport(outcome,i)}. {reading?.minimumRange != null && 'Closest ray reading '+reading.minimumRange.toFixed(2)+' u at tick '+reading.minRangeTick+'.'}</p>}
          {outcome.activity==='power' && reading && <p>Longest uninterrupted inspection · {reading.peakDwell} ticks. Dwell resets · {reading.dwellResets}.</p>}
          {reading?.firstAction && <small>Tick 1 wheels · L {reading.firstAction.leftWheel.toFixed(3)} / R {reading.firstAction.rightWheel.toFixed(3)}</small>}
        </article>;
      })}</div>
    </details>
    {mutation && <details><summary>{mutation.changed.length} changed parameters of {mutation.parent.length}</summary>
      <p>{mutation.operator} · seed {mutation.seed} · probability {mutation.rate} per weight · standard deviation {mutation.sigma}.</p>
      <p>The initial winner and selected parent came from training with selection, crossover and mutation. The matched parent and offspring measure this one mutation.</p>
      <table><thead><tr><th>Genome index</th><th>Parent</th><th>Offspring</th></tr></thead><tbody>
        {mutation.changed.map(p=><tr key={p.index}><td>{p.index}</td><td>{p.before.toPrecision(6)}</td><td>{p.after.toPrecision(6)}</td></tr>)}</tbody></table>
      <p>The exported comparison includes every full-precision weight.</p>
    </details>}
  </section>;
}
