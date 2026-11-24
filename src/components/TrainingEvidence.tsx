import { summarizeCases, type GenerationEvidence } from '../missionTraining/Training';
import type { CaseGroup, ReplaySelection } from '../missionTraining/TrainingArtifact';
import type { MissionReport } from '../missions/MissionRunner';

export type CaseLists = Record<CaseGroup | 'latest', readonly MissionReport[]>;
export type CaseSelection = { group: keyof CaseLists; index: number };
export const labels: Record<keyof CaseLists, string> = {
  initial: 'Initial generation’s best', champion: 'Training champion', reference: 'Reactive reference',
  evaluation: 'Unfamiliar evaluation', latest: 'Latest completed candidate',
};
export function portableSelection(selection: CaseSelection): ReplaySelection {
  return selection.group === 'latest' ? { group: 'champion', index: 0 } : { group: selection.group, index: selection.index };
}
export function TrainingEvidence({ history, lists, selection, select, inspect, expected, evaluationUse, baseline, champion }: {
  history: readonly GenerationEvidence[]; lists: CaseLists; selection: CaseSelection; select: (value: CaseSelection) => void;
  inspect: (report: MissionReport, selection: CaseSelection) => void; expected: number;
  evaluationUse: string; baseline?: number; champion?: number;
}) {
  const reports = lists[selection.group];
  const stats = summarizeCases(reports);
  return <div className="training-evidence">
    <section className="mission-card"><h2>Training selection</h2>
      <dl className="mission-stats"><div><dt>Initial generation’s best</dt><dd data-testid="training-initial">{baseline?.toFixed(3) ?? 'Measuring'}</dd></div>
        <div><dt>Selected training fitness</dt><dd data-testid="training-best">{champion?.toFixed(3) ?? 'Pending'}</dd></div></dl>
      <p>Selection uses finished training generations. Higher fitness ranks first. An exact tie keeps the earlier champion.</p>
      {history.length > 0 && <table><caption>Completed generations</caption><thead><tr><th>Gen.</th><th>Winner</th><th>Best</th><th>Mean</th><th>Solved / finished</th></tr></thead>
        <tbody>{history.map(row => <tr key={row.generation}><td>{row.generation}</td><td>{row.winnerId}</td><td>{row.best.toFixed(2)}</td><td>{row.mean.toFixed(2)}</td><td>{row.successfulEpisodes}/{row.completedEpisodes}</td></tr>)}</tbody></table>}
    </section>
    <section className="mission-card"><h2>Case evidence</h2>
      <label>Evidence to inspect<select value={selection.group} onChange={e => select({ group: e.target.value as keyof CaseLists, index: 0 })}>
        {(Object.keys(labels) as (keyof CaseLists)[]).map(key => <option key={key} value={key} disabled={!lists[key].length && selection.group !== key}>{labels[key]}</option>)}
      </select></label>
      {selection.group === 'evaluation' && <p><strong>{evaluationUse}</strong></p>}
      <p>{stats.completed} of {expected} cases finished · {stats.successes} successful. {stats.meanCompletionSeconds === null ? 'No successful completion time.' : 'Mean successful time ' + stats.meanCompletionSeconds.toFixed(2) + ' s.'}</p>
      {reports.map((r, index) => <div className="training-case" key={r.deployment.plan.scenarioId}>
        <div><strong>{r.deployment.plan.scenarioId}</strong><p>{r.status} · {r.summary.completedObjectives}/{r.summary.totalObjectives} objectives · {r.measurements.energyUsed.toFixed(2)} EU used · {r.measurements.collisions} contact steps</p>
          {r.status === 'failed' && <p>Unfinished · {r.deployment.plan.objectives[r.summary.completedObjectives]?.label} · {r.reason}</p>}</div>
        <button className="button" aria-pressed={selection.index === index} onClick={() => inspect(r, { group: selection.group, index })}>Inspect case {index + 1}</button>
      </div>)}
    </section>
  </div>;
}
