import { useState } from 'react';
import { academyEarned, activityKind, type AcademyOutcome, type FlightObservation } from '../academy/Academy';
import { mutationEvidence } from '../academy/AcademyEvidence';
import { lidarRayAngles } from '../sensors/LidarSensor';
import { PersonalReplay } from './PersonalReplay';

function scannerReport(o:AcademyOutcome, index:number) {
  const { blueprint,robot }=o.reports[index].deployment;
  const bearings=lidarRayAngles(0,robot.lidarCount,robot.lidarFov);
  const spacing=(bearings[1]-bearings[0])*180/Math.PI;
  return blueprint.rays+' rays · '+spacing.toFixed(1)+'° apart · '+(360-blueprint.fov)+'° outside the fan';
}

export function AcademyResults({ outcome:o, observed, archived }: {outcome:AcademyOutcome; observed?:FlightObservation[]; archived:boolean}) {
  const [selected,setSelected]=useState<number|null>(null);
  const mutation=mutationEvidence(o);
  const challenge=activityKind(o.activity)==='challenge';
  return <section className="mission-card academy-results" aria-label="Investigation results">
    <header><h2>{archived ? 'Saved investigation' : 'Flight results'}</h2>
      <b>{challenge ? (academyEarned(o) ? 'Challenge target met' : 'Challenge target missed') : 'Measured lesson'}</b></header>
    <div className="academy-cases">{o.reports.map((r,i)=>{
      const reading=observed?.[i];
      const next=r.deployment.plan.objectives[r.summary.completedObjectives];
      return <article key={o.labels[i]}><div className="academy-case-title"><h3>{o.labels[i]}</h3><span>{r.status}</span></div>
        <p>{r.deployment.blueprint.name} · {r.deployment.plan.scenarioId}</p>
        <dl><div><dt>Objectives</dt><dd>{r.summary.completedObjectives}/{r.summary.totalObjectives}</dd></div>
          <div><dt>Time</dt><dd>{r.measurements.steps} ticks · {r.summary.elapsedSeconds.toFixed(2)} s</dd></div>
          <div><dt>Energy used</dt><dd>{r.measurements.energyUsed.toFixed(3)} EU</dd></div>
          <div><dt>Contact steps</dt><dd>{r.measurements.collisions}</dd></div>
          <div><dt>Distance</dt><dd>{r.measurements.distanceTraveled.toFixed(1)} u</dd></div>
          {challenge && <div><dt>Campaign score</dt><dd>{r.summary.score}</dd></div>}</dl>
        {next && <p>Unfinished · {next.label}. {r.reason==='battery' ? 'Battery depleted.' : 'Tick budget reached.'}</p>}
        <p>{r.events.filter(e=>e.objectiveId).map(e=>e.objectiveId+' at '+e.tick).join(' · ') || 'No objective transition.'}</p>
        {o.activity==='scan' && <p>{scannerReport(o,i)}. {reading && 'Closest ray reading '+reading.minimumRange!.toFixed(2)+' u at tick '+reading.minRangeTick+'.'}</p>}
        {o.activity==='power' && reading && <p>Longest uninterrupted inspection · {reading.peakDwell} ticks. Dwell resets · {reading.dwellResets}.</p>}
        {reading?.firstAction && <small>Tick 1 wheels · L {reading.firstAction.leftWheel.toFixed(3)} / R {reading.firstAction.rightWheel.toFixed(3)}</small>}
        <button className="button" aria-pressed={selected===i} onClick={()=>setSelected(selected===i ? null : i)}>Inspect flight {i+1}</button>
      </article>;
    })}</div>
    {o.activity==='scan' && <p>Spreading the rays changes the gaps between samples. Both flights used the same reactive policy. Recorded energy includes scanner draw and wheel effort.</p>}
    {o.activity==='power' && <p>Completing an inspection requires consecutive slow ticks in its region. Compare its event tick, the energy spent on the trip and any contact steps.</p>}
    {mutation && <><p>Selection and crossover contributed to the recorded training history. The parent and offspring flights isolate one mutation on the same field and hardware.</p>
      <details><summary>{mutation.changed.length} changed parameters of {mutation.parent.length}</summary>
        <p>{mutation.operator} · seed {mutation.seed} · probability {mutation.rate} per weight · standard deviation {mutation.sigma}.</p>
        <table><thead><tr><th>Genome index</th><th>Parent</th><th>Offspring</th></tr></thead><tbody>
          {mutation.changed.map(p=><tr key={p.index}><td>{p.index}</td><td>{p.before.toPrecision(6)}</td><td>{p.after.toPrecision(6)}</td></tr>)}</tbody></table>
        <p>The exported investigation includes every full-precision weight.</p>
      </details></>}
    {o.activity==='generalization' && <p>Both flights used the same selected weights. A controller can fit its training layouts closely and perform differently elsewhere. This pair measures coverage of two layouts. The unfinished objective and contact counter show what happened on this flight.</p>}
    {selected!==null && <PersonalReplay key={selected} report={o.reports[selected]}
      trainingSuccess={o.activity==='generalization' && selected===1 && o.reports[0].status==='completed'}/>}
  </section>;
}
