import { useState } from 'react';
import { actionSeed, RandomController } from '../controllers/RandomController';
import { Simulation } from '../core/Simulation';
import type { RobotConfig, World } from '../core/types';

export function RandomTrials({ world, seed, robot }: { world: World; seed: number; robot: RobotConfig }) {
  const [results, setResults] = useState<{ seed: number; reached: boolean; distance: number }[]>([]);
  function measure() {
    const rows = Array.from({ length: 5 }, (_, trial) => {
      const id = actionSeed(seed, trial);
      const sim = new Simulation(world, robot, new RandomController(id));
      while (!sim.state.done) sim.step();
      return { seed: id, reached: sim.state.goalReached, distance: sim.state.goalDistance };
    });
    setResults(rows);
  }
  return <div>
    <p>Replay action seed {actionSeed(seed)}</p>
    <button className="button" onClick={measure}>Run five random trials</button>
    {results.length > 0 && <details open>
      <summary>{results.filter(row => row.reached).length}/5 reached the goal · mean final distance {Math.round(results.reduce((sum, row) => sum + row.distance, 0) / results.length)}</summary>
      {results.map(row => <p key={row.seed}>Seed {row.seed} · {row.reached ? 'Goal' : Math.round(row.distance) + ' units from goal'}</p>)}
    </details>}
  </div>;
}
