import type { MissionReport } from './MissionRunner';

const completedVerbs: Record<string, string> = {
  Reach: 'reached', Inspect: 'inspected', Collect: 'collected', Deliver: 'delivered',
  Activate: 'activated', Return: 'returned',
};

function completedAction(label: string) {
  const verb = label.split(' ')[0];
  return completedVerbs[verb] ? completedVerbs[verb] + label.slice(verb.length) : 'completed “' + label + '”';
}

function joinActions(actions: string[]) {
  if (actions.length < 3) return actions.join(' and ');
  return actions.slice(0,-1).join(', ') + ', and ' + actions.at(-1);
}

/** Read only the recorded run. Contact ticks count blocked steps, not individual crashes. */
export function describeRun(report: MissionReport): string {
  const { deployment, events, measurements, summary } = report;
  const completed = new Set(events.filter(e => e.objectiveId !== null).map(e => e.objectiveId));
  const objectives = deployment.plan.objectives;
  const actions = objectives.filter(o => completed.has(o.id)).map(o => completedAction(o.label));
  const elapsed = summary.elapsedSeconds.toFixed(2) + ' seconds';
  const parts = [actions.length ? 'The robot ' + joinActions(actions) + (report.status === 'completed' ? ' in ' + elapsed : '') + '.' : 'The robot completed no targets.'];
  if (report.status !== 'completed') {
    const ending = { battery:'The battery ran out of charge', 'step-budget':'The time limit ended the run', cancelled:'The run was cancelled', interrupted:'The run was interrupted', objectives:'The run ended' }[report.reason];
    parts.push(ending + ' at ' + elapsed + '.');
    const remaining = objectives.filter(o => !completed.has(o.id));
    if (remaining.length) parts.push('Unfinished ' + (remaining.length === 1 ? 'target' : 'targets') + ' · ' + remaining.map(o => o.label).join(' · ') + '.');
  }
  parts.push(measurements.collisions === 0 ? 'No contact was recorded.' :
    'Movement was blocked on ' + measurements.collisions + (measurements.collisions === 1 ? ' step.' : ' steps.'));
  return parts.join(' ');
}

export function measuredDifference(reference: MissionReport, trial: MissionReport, subject: string, referenceName: string): string {
  const targetCount = (r: MissionReport) => r.summary.completedObjectives + ' of ' + r.summary.totalObjectives;
  const parts = [subject + ' completed ' + targetCount(trial) + ' targets. ' + referenceName + ' completed ' + targetCount(reference) + '.'];
  if (trial.status === 'completed' && reference.status === 'completed') {
    const time = trial.summary.elapsedSeconds - reference.summary.elapsedSeconds;
    parts.push(time === 0 ? 'Both finished in ' + trial.summary.elapsedSeconds.toFixed(2) + ' seconds.' :
      subject + ' finished ' + Math.abs(time).toFixed(2) + ' seconds ' + (time < 0 ? 'sooner.' : 'later.'));
  }
  const energy = trial.measurements.energyUsed - reference.measurements.energyUsed;
  parts.push(Math.abs(energy) < 0.0005 ? 'Energy use matched to 0.001 energy units.' :
    subject + ' used ' + Math.abs(energy).toFixed(3) + (energy > 0 ? ' more' : ' fewer') + ' energy units on this run.');
  return parts.join(' ');
}
