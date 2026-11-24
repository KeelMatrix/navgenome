import { STARTERS, type Blueprint } from '../garage/Blueprint';
import { MISSION_IDS, type MissionId } from '../missions/Plan';
import { DEFAULT_TRAINING_SETTINGS, type TrainingPlan, type TrainingSettings } from '../missionTraining/TrainingPlan';

export interface TrainingSetup { mission: MissionId; seed: number; blueprint: Blueprint; settings: TrainingSettings }
export function missionTitle(id: MissionId) { return id.split('-').map(w => w[0].toUpperCase() + w.slice(1)).join(' '); }

export function TrainingPreflight({ setup, garage, change, plan, error, start }: {
  setup: TrainingSetup; garage: Blueprint; change: (value: TrainingSetup) => void; plan: TrainingPlan | null; error: string; start: () => void;
}) {
  const fields: [keyof TrainingSettings, string, number, number, number][] = [
    ['seed', 'Genetic seed', 0, 4294967295, 1], ['populationSize', 'Population size', 2, 24, 1],
    ['generations', 'Generations including initial', 2, 12, 1], ['hiddenSize', 'Hidden neurons', 2, 16, 1],
    ['mutationRate', 'Mutation probability', 0, 1, .01], ['mutationSigma', 'Mutation standard deviation', 0, 2, .05],
    ['crossoverRate', 'Crossover probability', 0, 1, .05], ['eliteFraction', 'Elite fraction', .01, .5, .01],
    ['tournamentSize', 'Tournament size', 2, 12, 1], ['policySeed', 'Policy seed', 0, 4294967295, 1],
  ];
  if (setup.mission === 'unfamiliar-territory') fields.push(['trainingCases', 'Training layouts', 1, 3, 1],
    ['evaluationCases', 'Evaluation layouts', 1, 5, 1], ['evaluationSeed', 'Evaluation suite seed', 0, 4294967295, 1]);
  return <section className="mission-card training-setup"><h2>Training setup</h2>
    <label>Training mission<select value={setup.mission} onChange={e => change({ ...setup, mission: e.target.value as MissionId,
      settings: { ...setup.settings, evaluationCases: setup.settings.evaluationCases || DEFAULT_TRAINING_SETTINGS.evaluationCases } })}>
      {MISSION_IDS.map(id => <option key={id} value={id}>{missionTitle(id)}</option>)}</select></label>
    <label>Training robot<select value="selected" onChange={e => change({ ...setup,
      blueprint: e.target.value === 'garage' ? garage : STARTERS.find(b => b.id === e.target.value)! })}>
      <option value="selected">{setup.blueprint.name} · selected</option><option value="garage">{garage.name} · Garage draft</option>
      {STARTERS.map(b => <option key={b.id} value={b.id}>{b.name} · starter</option>)}</select></label>
    <label>Training preset<select value={Object.entries(DEFAULT_TRAINING_SETTINGS).some(([key,val]) => key !== 'seed' && setup.settings[key as keyof TrainingSettings] !== val) ? 'custom' : setup.settings.seed === 42 ? 'guided' : setup.settings.seed === 1 ? 'diagnosis' : 'custom'}
      onChange={e => change({ ...setup, settings: { ...DEFAULT_TRAINING_SETTINGS, seed: e.target.value === 'diagnosis' ? 1 : 42 } })}>
      <option value="guided">Guided evolution</option><option value="diagnosis">Failure analysis</option><option value="custom" disabled>Adjusted configuration</option>
    </select></label>
    <p>With Pocket Navigator on floodplain 42, Guided evolution solved both training layouts. The Failure analysis champion missed the evacuation beacon on two evaluation layouts.</p>
    <details><summary>Advanced configuration</summary><div className="training-fields">
      {setup.mission === 'unfamiliar-territory' && <label>First layout seed<input type="number" min={0} max={4294967295} step={1} value={Number.isNaN(setup.seed) ? '' : setup.seed} onChange={e => change({ ...setup, seed: e.target.valueAsNumber })}/></label>}
      {fields.map(([field, label, min, max, step]) => <label key={field}>{label}<input type="number" min={min} max={max} step={step}
        value={Number.isNaN(setup.settings[field]) ? '' : setup.settings[field]} onChange={e => change({ ...setup, settings: { ...setup.settings, [field]: e.target.valueAsNumber } })}/></label>)}
    </div></details>
    <p>{setup.mission === 'unfamiliar-territory' ? 'Every candidate flies the same training layouts. Separate floodplains are reserved for evaluation.' : 'Single-scenario training. This authored assignment has one layout.'}</p>
    {error && <p className="mission-warning" role="alert">{error}</p>}
    {plan && <p><strong>{plan.architecture.inputs} → {plan.architecture.hidden} → 2 network</strong> · {plan.settings.populationSize} candidates × {plan.settings.generations} generations · up to {plan.maxEpisodes} episodes and {plan.maxTicks.toLocaleString()} fixed ticks.</p>}
    <button className="button button-primary" disabled={!plan} onClick={start}>Run initial generation</button>
  </section>;
}
