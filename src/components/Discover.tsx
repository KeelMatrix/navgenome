import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Pause, Play, RotateCcw } from 'lucide-react';
import { Discovery, DISCOVERY, GENERATIONS } from '../evolution/Discovery';
import { COURSES } from '../environments/Course';
import { drawWorld } from '../rendering/drawWorld';
import './discover.css';

const outcome = (reached: boolean, distance: number, steps: number) => reached
  ? 'Goal in ' + (steps * DISCOVERY.robot.fixedDt).toFixed(1) + ' s'
  : Math.round(distance) + ' units from goal';

function preview() {
  const demo = new Discovery();
  demo.advance(420);
  return demo;
}

export function Discover({ explore }: { explore: () => void }) {
  const [course, setCourse] = useState('narrow-passages');
  const [prediction, predict] = useState('');
  const [mutation, setMutation] = useState(0.12);
  const [demo, setDemo] = useState(preview);
  const [running, setRunning] = useState(false);
  const [frame, refresh] = useState(0);
  const canvas = useRef<HTMLCanvasElement>(null);
  const { runner, phase, done, field } = demo;
  const ready = phase === 'preview';
  const training = phase === 'training';
  const testing = phase === 'test';
  const comparing = phase === 'comparison';
  const challenge = !!demo.baseline;
  const first = demo.trials[0]?.state;
  const champion = runner.champion;
  const final = demo.trials.at(-1)?.state;

  useEffect(() => {
    const ctx = canvas.current?.getContext('2d');
    if (!ctx) return;
    const robots = demo.robots;
    const colors = final ? { first: '#7ad6ff', winner: '#ffc064' } :
      Object.fromEntries(robots.map(robot => [robot.state.id, '#78dceb']));
    drawWorld(ctx, 960, 600, field, robots, DISCOVERY.robot, { x: 0, y: 0, scale: 1 }, {
      selectedId: final ? 'winner' : null, showSensors: !!final, showTrails: true, showLabels: false, robotColors: colors,
    });
  }, [demo, frame, field, final]);

  useEffect(() => {
    if (!running) return;
    let id: number;
    let previous = performance.now();
    let pending = 0;
    const animate = (time: number) => {
      // Bound catch-up after slow frames. Never change the physics timestep.
      pending += Math.max(0, Math.min(60, time - previous)) * (demo.trials.length ? 0.30 : 0.60);
      previous = time;
      demo.advance(Math.floor(pending));
      pending %= 1;
      refresh(value => value + 1);
      if (demo.done) setRunning(false);
      else id = requestAnimationFrame(animate);
    };
    const hide = () => { if (document.hidden) setRunning(false); };
    document.addEventListener('visibilitychange', hide);
    id = requestAnimationFrame(animate);
    return () => {
      cancelAnimationFrame(id);
      document.removeEventListener('visibilitychange', hide);
    };
  }, [demo, running]);

  function start() {
    const next = new Discovery();
    next.phase = 'training';
    setDemo(next);
    setRunning(true);
  }
  function replay(test: boolean) {
    demo.replay(test, course);
    refresh(value => value + 1);
    setRunning(true);
  }
  function retrain() {
    setDemo(demo.challenge(mutation));
    setRunning(true);
  }
  const title = ready ? 'Can robots learn to steer?' : training ? 'Watch the paths change' :
    testing ? 'Can it handle a new course?' : challenge ? 'Did training help?' : 'Did evolution help?';
  const detail = ready ? 'Each robot starts with a random neural network. Can six generations get one to the green target?' :
    training ? 'The lines show independent drives. Each generation keeps the two best drivers and mixes their steering rules to breed the rest.' :
    testing ? done ? (prediction ? (final?.goalReached === (prediction === 'yes') ? 'You called it! ' : 'Surprise! ') : '') +
      (final?.goalReached ? 'It reached the goal. Can you beat its time?' : 'It missed the goal. Give the original driver six generations on this course and compare the paths.') :
      'The Slalom winner gets one attempt here without further training.' :
    challenge ? 'Blue is your original Slalom winner. Gold is the best driver after training on this course. Their paths may overlap.' :
    'Blue shows the best driver in generation one. Gold shows the best of six generations. How will it do on a different course?';
  const choose = !challenge && !testing;
  const retry = done && (testing || challenge);

  return <section className="discover" aria-label="Guided experiment">
    <div className="discover-copy">
      <div className="discover-tag">Experimental · Robot evolution</div>
      <h1>{title}</h1>
      <p>{detail}</p>
      {choose && <div className="discover-options">
        <label>Next course<select value={course} onChange={e => { setCourse(e.target.value); predict(''); }}>
          {COURSES.filter(item => item.id !== DISCOVERY.courseId).map(item =>
            <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></label>
        <label>Will it reach the goal?<select value={prediction} onChange={e => predict(e.target.value)}>
          <option value="">Predict (optional)</option><option value="yes">Yes</option><option value="no">No</option>
        </select></label>
      </div>}
      {(choose || retry) && <label className="discover-rate">Mutation rate for the rematch
        <select value={mutation} onChange={e => setMutation(Number(e.target.value))}>
          <option value={0.04}>4% · fewer changes</option><option value={0.12}>12% · standard</option><option value={0.3}>30% · more changes</option>
        </select>
      </label>}
      <div className="discover-actions">
        {ready ? <button className="button button-primary" onClick={start}><Play size={16}/> Watch robots evolve</button> :
          !done ? <button className="button button-primary" onClick={() => setRunning(!running)}>
            {running ? <><Pause size={16}/> Pause</> : <><Play size={16}/> Resume</>}</button> :
          retry ? <button className="button button-primary" onClick={retrain}>Train to beat this course <ArrowRight size={16}/></button> :
          <button className="button button-primary" onClick={() => replay(true)}>Test on a new course <ArrowRight size={16}/></button>}
        {testing && done && <button className="button button-ghost" onClick={() => replay(false)}>Compare on Slalom</button>}
        {done && <button className="button button-ghost" onClick={() => replay(testing)}><RotateCcw size={14}/> Replay</button>}
      </div>
      <div className="discover-results" role="status">
        {ready ? '24 robots · 6 generations · Runs in your browser' :
          training ? 'Generation ' + runner.generation + ' of ' + GENERATIONS + ' · ' + runner.totalEvaluations + ' attempts complete' :
          <>
            {challenge && first && <div>Original <strong>{first.done ? outcome(first.goalReached, first.goalDistance, first.steps) : 'Driving…'}</strong></div>}
            {!challenge && comparing && demo.first && <div>First generation <strong>{outcome(demo.first.result.goalReached, demo.first.result.finalDistance, demo.first.result.steps)}</strong></div>}
            {champion && <div>Best on {runner.world.name} <strong>{outcome(champion.result.goalReached, champion.result.finalDistance, champion.result.steps)}</strong></div>}
            {testing && final && <div>{field.name} <strong>{done ? outcome(final.goalReached, final.goalDistance, final.steps) : 'Driving…'}</strong></div>}
          </>}
      </div>
    </div>
    <figure>
      <figcaption><b>{field.name}</b><span>{ready ? 'Preview · first generation' : done ? 'Finished' : !running ? 'Paused' :
        training ? 'Live · generation ' + runner.generation : comparing ? 'Replay · first vs best' : 'Live · new course'}</span></figcaption>
      <canvas width="960" height="600" ref={canvas} aria-label="Robot paths from the left start to the green target on the right"/>
    </figure>
    <footer>
      <details><summary>How does it work?</summary>
        <p>Each neural network turns distance readings and the direction of the target into wheel speeds. Reaching the target beats every miss. Progress helps, while collisions and standing still cost points. The dashed circles mark optional checkpoints.</p>
        <p>Each generation keeps the two top drivers and breeds the rest from selected parents. The mutation rate is the chance each network weight changes. The rematch starts with the original winner and 23 random drivers. Both runs use seed 7. Try other seeds in Evolution, where a new experiment starts with its own settings.</p>
      </details>
      {done && <div><button className="button button-ghost" onClick={start}>Start over</button>
        <button className="button button-ghost" onClick={explore}>Open Evolution <ArrowRight size={14}/></button></div>}
    </footer>
  </section>;
}
