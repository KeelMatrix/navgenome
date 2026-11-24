import { useState } from 'react';
import { compareParts, compareRobotConfigs, deriveDesign } from '../garage/Blueprint';
import type { RobotCard } from '../personal/LibraryData';

export function DesignComparison({ cards, robot, index }: { cards: RobotCard[]; robot: RobotCard; index: number }) {
  const [choice, setChoice] = useState('');
  const options = cards.flatMap(card => card.revisions.map((blueprint, i) => ({
    id: card.id + '/' + i, label: card.blueprint.name + ' · revision ' + (i + 1), blueprint,
  })).filter((_, i) => robot.id !== card.id || i !== index));
  if (!options.length) return null;
  const compared = options.find(option => option.id === choice);
  const base = robot.revisions[index];
  const parts = compared ? compareParts(base, compared.blueprint).filter(p => p.part !== 'finish') : [];
  const derived = compared ? compareRobotConfigs(deriveDesign(base).robot, deriveDesign(compared.blueprint).robot) : [];
  return <details className="personal-compare"><summary>Compare saved designs</summary>
    <p>From {robot.blueprint.name} · revision {index + 1}</p>
    <label className="garage-field">Compare hardware with<select value={compared?.id ?? ''} onChange={e => setChoice(e.target.value)}>
      <option value="">Choose a robot revision</option>{options.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
    </select></label>
    {compared && <>{parts.length ? <ul>{parts.map(p => <li key={p.part}>{p.part} · {p.before} → {p.after}</li>)}</ul> : <p>Both revisions use the same parts.</p>}
      {derived.length > 0 && <><p>Physical configuration changes</p><ul>{derived.map(p => <li key={p.field}>{p.field} · {String(p.before)} → {String(p.after)}</li>)}</ul>
        <p>Neural controllers require their full trained hardware configuration. Run both designs with reactive control to measure the effect on a mission.</p></>}
    </>}
  </details>;
}
