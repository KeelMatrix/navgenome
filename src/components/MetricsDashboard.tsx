import { Activity, ArrowUpRight, Flag, Layers, Users, Zap } from 'lucide-react';
import type { EvolutionSnapshot } from '../core/types';
interface Props { snapshot: EvolutionSnapshot; status: string }
const number = (value: number) => new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(value);
const compact = (value: number) => new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(value);
export function MetricsDashboard({ snapshot, status }: Props) {
  const last = snapshot.history.at(-1), previous = snapshot.history.at(-2);
  const gain = last && previous ? last.best - previous.best : null;
  const metrics = [
    { name: 'GENERATION', value: String(snapshot.generation).padStart(3, '0'), unit: '', icon: Layers, note: `${Math.max(0, snapshot.generation - 1)} completed`, accent: '' },
    { name: 'BEST FITNESS', value: last ? last.best.toFixed(1) : '—', unit: '', icon: ArrowUpRight, note: gain === null ? 'Awaiting evaluation' : `${gain >= 0 ? '+' : ''}${gain.toFixed(1)} from previous`, accent: 'cyan' },
    { name: 'MEAN FITNESS', value: last ? last.mean.toFixed(1) : '—', unit: '', icon: Activity, note: last ? `Median ${last.median.toFixed(1)} · worst ${last.worst.toFixed(1)}` : 'Population average', accent: '' },
    { name: 'SUCCESS RATE', value: last ? (last.successRate * 100).toFixed(0) : '—', unit: last ? '%' : '', icon: Flag, note: last ? `${last.averageCollisions.toFixed(1)} collisions / robot` : 'Robots reaching target', accent: 'green' },
    { name: 'POPULATION', value: number(snapshot.populationSize), unit: '', icon: Users, note: `${snapshot.evaluated} / ${snapshot.populationSize} evaluated`, accent: '' },
    { name: 'COMPUTE RATE', value: last ? number(last.evaluationsPerSecond) : '—', unit: last ? '/s' : '', icon: Zap, note: last ? `${compact(last.stepsPerSecond)} steps/s · ${(last.durationMs / 1000).toFixed(2)}s/gen` : 'Measured after each generation', accent: '' },
  ];
  return <section className="metrics-strip" aria-label={`Live experiment metrics. Status ${status}`}>{metrics.map(({ name, value, unit, icon: Icon, note, accent }) => <div className={`metric-card ${accent}`} key={name} title={name === 'COMPUTE RATE' ? 'Evaluations per second of engine computation. Playback pacing and idle time are excluded.' : undefined}><div className="metric-label">{name}<Icon size={14}/></div><div className="metric-value">{value}<span>{unit}</span></div><div className="metric-note">{note}</div></div>)}</section>;
}
