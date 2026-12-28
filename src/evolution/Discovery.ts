import { NeuralController } from '../controllers/NeuralController';
import { Simulation } from '../core/Simulation';
import type { Champion, RobotSnapshot } from '../core/types';
import { getCourse } from '../environments/Course';
import { DEFAULT_CONFIG } from '../experiments/ExperimentConfig';
import { EvolutionRunner } from './EvolutionRunner';

export const DISCOVERY = { ...DEFAULT_CONFIG, populationSize: 24, seed: 7 };
export const GENERATIONS = 6;
export const TEST_COURSE = 'narrow-passages';

// One bounded, local experiment. Replay never advances the population.
export class Discovery {
  readonly runner: EvolutionRunner;
  constructor(readonly baseline?: Champion, courseId = DISCOVERY.courseId, mutationRate = DISCOVERY.mutationRate) {
    this.runner = new EvolutionRunner({ ...DISCOVERY, courseId, mutationRate }, baseline?.genome);
  }

  challenge(rate: number) {
    const original = this.baseline ?? this.runner.champion;
    if (!this.done || !original || (!this.baseline && this.phase !== 'test')) throw new Error('Finish the transfer attempt first.');
    const next = new Discovery(original, this.field.id, rate);
    next.phase = 'training';
    return next;
  }
  first: Champion | null = null;
  trials: Simulation[] = [];
  phase: 'preview' | 'training' | 'comparison' | 'test' = 'preview';

  get done() {
    return this.trials.length > 0 && this.trials.every(sim => sim.state.done);
  }

  get field() {
    return this.trials[0]?.world ?? this.runner.world;
  }

  get robots(): RobotSnapshot[] {
    return (this.trials.length ? this.trials : this.runner.simulations).map(sim => ({
      state: sim.state, observation: sim.observation, trail: sim.trail, fitness: 0,
    }));
  }

  replay(test: boolean, course = TEST_COURSE) {
    const { champion, architecture, config } = this.runner;
    if (!this.first || !champion || this.runner.generation <= GENERATIONS) return;
    this.phase = test ? 'test' : 'comparison';
    const world = test ? getCourse(course, config.seed) : this.runner.world;
    const make = (entry: Champion, id: string) => new Simulation(world, config.robot,
      new NeuralController(entry.genome, architecture), id);
    this.trials = test ? [make(champion, 'winner')] : [make(this.baseline ?? this.first, 'first'), make(champion, 'winner')];
  }

  advance(steps: number) {
    for (let i = 0; i < steps && !this.done; i++) {
      if (this.trials.length) {
        for (const sim of this.trials) if (!sim.state.done) sim.step();
      } else {
        this.runner.tick();
        this.first ??= this.runner.champion;
        if (this.runner.generation > GENERATIONS) this.replay(false);
      }
    }
  }
}
