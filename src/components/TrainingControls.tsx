import { COURSES, getCourse } from '../environments/Course';
import { ChevronDown, FlaskConical, SlidersHorizontal } from 'lucide-react';
import type { ExperimentConfig } from '../core/types';

interface Props { config: ExperimentConfig; onChange: (config: ExperimentConfig) => void; locked: boolean }
function CoursePreview({ id }: { id: string }) {
  const world = getCourse(id);
  return <svg viewBox={`0 0 ${world.width} ${world.height}`} aria-hidden="true">
    <rect width={world.width} height={world.height} fill="#111e29" />
    <g fill="#597887">{world.obstacles.map((shape, index) => shape.kind === 'circle'
      ? <circle key={index} cx={shape.x} cy={shape.y} r={shape.radius}/>
      : <rect key={index} x={shape.x} y={shape.y} width={shape.width} height={shape.height}/>)}</g>
    <circle cx={world.spawn.x} cy={world.spawn.y} r={45} fill="#70cddd"/>
    <circle cx={world.goal.x} cy={world.goal.y} r={45} fill="#6ddeb4"/>
  </svg>;
}
export function TrainingControls({ config, onChange, locked }: Props) {
  const update = (value: Partial<ExperimentConfig>) => onChange({ ...config, ...value });
  return <aside className="setup-panel panel">
    <div className="panel-heading"><span><SlidersHorizontal size={15} /> Experiment setup</span><span className="micro-tag">CONFIG</span></div>
    <fieldset disabled={locked} className="config-fieldset">
      <div className="field-section"><div className="section-label">ENVIRONMENT<span>{COURSES.length} courses</span></div><div className="course-grid">{COURSES.map(course => <button type="button" key={course.id} className={`course-option ${config.courseId === course.id ? 'selected' : ''}`} aria-pressed={config.courseId === course.id} onClick={() => update({ courseId: course.id })}><CoursePreview id={course.id} /><span>{course.name}</span></button>)}</div><p className="field-hint">{COURSES.find(course => course.id === config.courseId)?.description}</p></div>
      <div className="field-section"><div className="section-label">EVOLUTION</div>
        <p className="field-hint">Mutation rate controls how often weights change. Strength sets the size of each change. Elites keep their weights intact.</p>
        <label className="range-label" htmlFor="population">Population size <strong>{config.populationSize}<small>robots</small></strong></label><input id="population" type="range" min="20" max="200" step="1" value={config.populationSize} onChange={event => update({ populationSize: Number(event.target.value) })} /><div className="range-limits"><span>20</span><span>200</span></div>
        <div className="config-row"><label htmlFor="mutation-rate">Mutation rate</label><div className="input-suffix"><input id="mutation-rate" type="number" min="0" max="100" step="1" value={Math.round(config.mutationRate * 100)} onChange={event => update({ mutationRate: Math.min(100, Math.max(0, Number(event.target.value))) / 100 })}/><span>%</span></div></div>
        <div className="config-row"><label htmlFor="mutation-strength">Mutation strength</label><input id="mutation-strength" className="small-input" type="number" min="0" max="2" step="0.05" value={config.mutationSigma} onChange={event => update({ mutationSigma: Math.min(2, Math.max(0, Number(event.target.value))) })}/></div>
        <div className="config-row"><label htmlFor="elite-fraction">Elite retention</label><div className="input-suffix"><input id="elite-fraction" type="number" min="1" max="50" step="1" value={Math.round(config.eliteFraction * 100)} onChange={event => update({ eliteFraction: Math.min(50, Math.max(1, Number(event.target.value))) / 100 })}/><span>%</span></div></div>
      </div>
      <div className="field-section"><div className="section-label">REPRODUCIBILITY</div><div className="config-row"><label htmlFor="random-seed">Random seed</label><input id="random-seed" className="small-input seed-input" type="number" min="0" max="4294967295" step="1" value={config.seed} onChange={event => update({ seed: Math.min(4294967295, Math.max(0, Math.trunc(Number(event.target.value)))) })}/></div><p className="field-hint">The seed fixes the starting pose and initial networks. To repeat Discover, use Slalom, 24 robots and seed 7 with the other defaults.</p></div>
      <details className="advanced-settings"><summary><span><FlaskConical size={14}/> Advanced settings</span><ChevronDown size={13}/></summary><div className="advanced-fields"><label className="config-row" htmlFor="max-steps">Steps per episode<input id="max-steps" className="small-input" type="number" min="100" max="10000" step="100" value={config.robot.maxSteps} onChange={event => update({ robot: { ...config.robot, maxSteps: Math.min(10000, Math.max(100, Math.trunc(Number(event.target.value)))) } })}/></label><label className="config-row" htmlFor="lidar-count">Lidar rays<input id="lidar-count" className="small-input" type="number" min="3" max="21" step="2" value={config.robot.lidarCount} onChange={event => update({ robot: { ...config.robot, lidarCount: Math.min(21, Math.max(3, Math.trunc(Number(event.target.value)))) } })}/></label><label className="config-row" htmlFor="lidar-range">Sensor range<input id="lidar-range" className="small-input" type="number" min="50" max="400" step="10" value={config.robot.lidarRange} onChange={event => update({ robot: { ...config.robot, lidarRange: Math.min(400, Math.max(50, Number(event.target.value))) } })}/></label></div></details>
    </fieldset><div className="setup-note"><span className="tiny-dot"/>{locked ? 'Stop to edit; Start creates a new run' : 'Configuration ready for a new run'}</div>
  </aside>;
}
