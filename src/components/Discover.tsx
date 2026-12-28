import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Pause, Play, RotateCcw } from 'lucide-react';
import { Discovery, DISCOVERY, GENERATIONS } from '../evolution/Discovery';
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
  const [demo, setDemo] = useState(preview);
  const [running, setRunning] = useState(false);
  const [frame, refresh] = useState(0);
  const canvas = useRef<HTMLCanvasElement>(null);
  const { runner, phase, done, field } = demo;
  const ready = phase === 'preview';
  const training = phase === 'training';
  const testing = phase === 'test';
  const comparing = phase === 'comparison';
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
    demo.replay(test);
    refresh(value => value + 1);
    setRunning(true);
  }
  const title = ready ? 'Can robots learn to steer?' : training ? 'Watch the paths change' :
    testing ? 'Can it handle a new course?' : 'Did evolution help?';
  const detail = ready ? 'Each robot starts with a random neural network. Can six generations of selection and mutation get one to the green target?' :
    training ? 'Each line is a separate attempt. Better drivers pass on their steering rules with small random changes. Robots can overlap.' :
    testing ? done ? final?.goalReached ? 'It reached both targets. Two courses are still a small sample.' :
      'It missed this target. A controller selected on one layout can struggle when the walls move.' :
      'Same driver, different walls. It gets one attempt with no further training.' :
    'Blue traces the top driver from generation one. Gold shows the best driver from all six generations. Both start in exactly the same place.';

  return <section className="discover" aria-label="Guided experiment">
    <div className="discover-copy">
      <div className="discover-tag">Experimental · Robot evolution</div>
      <h1>{title}</h1>
      <p>{detail}</p>
      <div className="discover-actions">
        {ready ? <button className="button button-primary" onClick={start}><Play size={16}/> Watch robots evolve</button> :
          !done ? <button className="button button-primary" onClick={() => setRunning(!running)}>
            {running ? <><Pause size={16}/> Pause</> : <><Play size={16}/> Resume</>}</button> :
          <button className="button button-primary" onClick={() => replay(!testing)}>
            {testing ? 'Compare on Slalom' : 'Test on a new course'} <ArrowRight size={16}/></button>}
        {done && <button className="button button-ghost" onClick={() => replay(testing)}><RotateCcw size={14}/> Replay</button>}
      </div>
      <div className="discover-results" role="status">
        {ready ? '24 robots · 6 generations · Runs in your browser' :
          training ? 'Generation ' + runner.generation + ' of ' + GENERATIONS + ' · ' + runner.totalEvaluations + ' attempts complete' :
          <>
            {comparing && demo.first && <div>First generation <strong>{outcome(demo.first.result.goalReached, demo.first.result.finalDistance, demo.first.result.steps)}</strong></div>}
            {champion && <div>Best on Slalom <strong>{outcome(champion.result.goalReached, champion.result.finalDistance, champion.result.steps)}</strong></div>}
            {testing && final && <div>Narrow Passages <strong>{done ? outcome(final.goalReached, final.goalDistance, final.steps) : 'Driving…'}</strong></div>}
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
        <p>Each generation keeps the two top drivers and breeds the rest from selected parents. Only the network weights change. Seed 7 repeats this example. Try other seeds in Evolution, where a new experiment starts with its own settings.</p>
      </details>
      {done && <div><button className="button button-ghost" onClick={start}>Start over</button>
        <button className="button button-ghost" onClick={explore}>Open Evolution <ArrowRight size={14}/></button></div>}
    </footer>
  </section>;
}
