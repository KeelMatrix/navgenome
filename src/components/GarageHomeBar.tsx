import { useState, useSyncExternalStore } from 'react';
import { ArrowRight, BookOpen, Flag } from 'lucide-react';
import { ACTIVITIES, activityDefinition } from '../academy/Academy';
import { createMissionPlan } from '../missions/Plan';
import { BlueprintPreview } from './BlueprintPreview';
import type { CollectionDestination, PersonalActions } from './PersonalCollection';

const firstLesson = activityDefinition('fit');
const firstRobot = createMissionPlan(firstLesson.mission).recommended;

export interface AcademyReturn {title: string; label: string; open: () => void}

export function GarageHomeBar({library,onAcademy,onOpen,academyReturn}: Pick<PersonalActions, 'library' | 'onAcademy'> & {
  onOpen: (destination: CollectionDestination, triggerId: string) => void;
  academyReturn?: AcademyReturn;
}) {
  const {data,ready} = useSyncExternalStore(library.subscribe,library.snapshot);
  const [error,setError] = useState('');
  const comparison = data.investigations.at(-1);
  const run = data.attempts.at(-1);
  const selected = data.robots.find(row=>row.id===data.selectedRobotId && !row.archived) ??
    data.robots.find(row=>row.id===run?.robotId && !row.archived) ?? data.robots.find(row=>!row.archived);
  const earned = new Set(data.investigations.filter(row=>row.earned).map(row=>row.activity));
  const next = ACTIVITIES.find(activity=>!earned.has(activity.id));
  if (!ready) return <p role="status">Opening your garage…</p>;
  if (!academyReturn && !data.robots.length && !comparison && !run) return <section className="garage-first-run" aria-labelledby="first-run-title">
    <div className="garage-first-robot"><BlueprintPreview design={firstRobot} miniature/></div>
    <div className="garage-first-copy"><span className="garage-kicker"><Flag size={14}/> First experiment</span>
      <h2 id="first-run-title">{firstLesson.title}</h2>
      <p>Choose a body for {firstRobot.name} and watch it drive through a 24-unit gate.</p>
    </div>
    <button className="button button-primary" id="garage-next-activity" onClick={()=>onAcademy('fit')}>Try the gate <ArrowRight size={16}/></button>
  </section>;
  return <section className="garage-continue" aria-labelledby="continue-title">
    <h2 id="continue-title">Continue your work</h2>
    {academyReturn && <div className="garage-recent-row garage-session-row">
      <div><small>Open in this tab</small><strong>{academyReturn.title}</strong></div>
      <button className="button button-primary" id="garage-open-experiment" onClick={academyReturn.open}>{academyReturn.label}</button>
    </div>}
    <div className="garage-recent-items">
      {selected && <div className="garage-recent-row"><div className="garage-recent-robot"><BlueprintPreview design={selected.blueprint} miniature/></div>
        <div><small>Saved robot</small><strong>{selected.blueprint.name}</strong><span>Revision {selected.currentRevision} · {selected.blueprint.chassis} body</span></div>
        <button className="button" id="garage-saved-robot" onClick={()=>onOpen({section:'Robots',robotId:selected.id},'garage-saved-robot')}>Open saved robot</button>
      </div>}
      {comparison && <div className="garage-recent-row"><div><small>Last saved comparison</small><strong>{activityDefinition(comparison.activity).title}</strong>
        <span>{comparison.origin==='local'?'Measured here':'Imported history'} · {comparison.attemptIds.length} {comparison.attemptIds.length===1?'run':'runs'}</span></div>
        <button className={'button'+(academyReturn?'':' button-primary')} id="garage-recent-comparison" onClick={()=>{
          try { onAcademy(comparison.activity,library.outcome(comparison.id),comparison.origin==='local'?'local':'imported'); }
          catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not open this saved comparison.'); }
        }}>Reopen saved comparison</button>
      </div>}
      {run && <div className="garage-recent-row"><div><small>Last pinned run</small><strong>{run.name}</strong>
        <span>{run.report.deployment.blueprint.name} · {run.report.status}{run.origin==='imported'?' · imported history':''}</span></div>
        <button className="button" id="garage-pinned-run" onClick={()=>onOpen({section:'Pinned runs',flightId:run.id},'garage-pinned-run')}>Open pinned run</button>
      </div>}
    </div>
    {next && next.title!==academyReturn?.title && <button className="garage-next-link" id="garage-next-activity" onClick={()=>onAcademy(next.id)}><BookOpen size={15}/> {next.kind==='lesson'?'Next lesson':'Next challenge'} · {next.title} <ArrowRight size={14}/></button>}
    {error && <p role="alert">{error}</p>}
  </section>;
}
