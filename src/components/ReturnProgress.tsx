import { ACTIVITIES, activityDefinition, type ActivityId } from '../academy/Academy';
import type { LibraryData } from '../personal/LibraryData';
import type { CampaignData } from '../missions/CampaignStorage';
import { MISSION_IDS } from '../missions/Plan';

interface Props {
  data: LibraryData;
  campaign: CampaignData;
  openAcademy: (activity?: ActivityId, savedId?: string) => void;
  garage: () => void;
  missions: () => void;
}

export function ReturnProgress({ data, campaign, openAcademy, garage, missions }: Props) {
  const robots = data.robots.filter(card => !card.archived);
  const latest = data.investigations.filter(item => item.origin === 'local').at(-1);
  const incomplete = ACTIVITIES.find(activity => activity.kind === 'challenge' &&
    !data.investigations.some(row => row.origin === 'local' && row.activity === activity.id && row.earned));
  const bests = campaign.attempts.filter(entry => campaign.best[entry.report.deployment.plan.id] === entry.id);
  if (!robots.length && !latest && !campaign.attempts.length) return null;

  return <section aria-label="Your progress" className="return-progress">
    <h2>Continue your experiment</h2>
    <div>
      {latest && <button className="button button-primary" onClick={() => openAcademy(latest.activity, latest.id)}>
        Resume {activityDefinition(latest.activity).title}
      </button>}
      {robots.length > 0 && <button className="button button-ghost" onClick={garage}>
        Saved robots ({robots.length}) · {robots.find(r => r.id === data.selectedRobotId)?.blueprint.name ?? robots[0].blueprint.name}
      </button>}
      <button className="button button-ghost" onClick={missions}>Rescues {campaign.completed.length}/{MISSION_IDS.length}</button>
      {incomplete && <button className="button button-ghost" onClick={() => openAcademy(incomplete.id)}>Try {incomplete.title}</button>}
    </div>
    {bests.length > 0 && <details open>
      <summary>Personal bests · Can you finish faster using less energy?</summary>
      {bests.map(({id, report}) => <p key={id}>{report.deployment.plan.title} · {report.summary.score} points ·
        {' '}{(report.measurements.steps / 60).toFixed(2)} s · {report.measurements.energyUsed.toFixed(2)} energy units</p>)}
    </details>}
  </section>;
}
