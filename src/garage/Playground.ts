import { ReactiveController } from '../controllers/ReactiveController';
import { Simulation } from '../core/Simulation';
import { clamp } from '../core/Physics';
import type { RobotAction, RobotController, RobotSnapshot, World } from '../core/types';
import { validateReachability } from '../environments/Reachability';
import { deriveDesign, validateBlueprint, type Blueprint } from './Blueprint';

export const GARAGE_YARD: World = {
  id: 'workshop-yard-1', name: 'Workshop test yard', description: 'A tight gate, staggered bollards and a longer outside lane.',
  width: 540, height: 258, spawn: { x: 43, y: 132, heading: 0 }, goal: { x: 492, y: 127, radius: 17 },
  checkpoints: [], obstacles: [
    { kind: 'rect', x: 135, y: 53, width: 30, height: 64 },
    { kind: 'rect', x: 135, y: 147, width: 30, height: 61 },
    { kind: 'circle', x: 245, y: 119, radius: 23 },
    { kind: 'rect', x: 295, y: 163, width: 77, height: 25 },
    { kind: 'circle', x: 359, y: 75, radius: 20 },
    { kind: 'rect', x: 411, y: 116, width: 20, height: 55 },
  ],
};

export type DriveMode = 'manual' | 'reactive';
export const DRIVE_KEYS = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyW', 'KeyS', 'KeyA', 'KeyD'];
export function wheelCommand(held: ReadonlySet<string>): RobotAction {
  const down = (arrow: string, key: string) => Number(held.has(arrow) || held.has(key));
  const forward = down('ArrowUp', 'KeyW') - down('ArrowDown', 'KeyS');
  const turn = down('ArrowRight', 'KeyD') - down('ArrowLeft', 'KeyA');
  return { leftWheel: clamp(forward + turn * 0.65, -1, 1), rightWheel: clamp(forward - turn * 0.65, -1, 1) };
}

class ManualDrive implements RobotController {
  readonly actions: RobotAction[] = [];
  readonly held = new Set<string>();
  reset() { this.actions.length = 0; this.held.clear(); }
  act() {
    const action = wheelCommand(this.held);
    this.actions.push(action);
    return action;
  }
}

export class Playground {
  readonly blueprint: Blueprint;
  readonly simulation: Simulation;
  readonly manual = new ManualDrive();
  private accumulated = 0;

  constructor(draft: Blueprint, readonly mode: DriveMode) {
    this.blueprint = validateBlueprint({ ...draft });
    const { robot } = deriveDesign(this.blueprint);
    const yard = structuredClone(GARAGE_YARD);
    const clearance = validateReachability(yard, { robotRadius: robot.radius, safetyMargin: 1, gridSize: 8 });
    if (!clearance.reachable) throw new Error(`This design cannot clear the test yard. ${clearance.reason}`);
    this.simulation = new Simulation(yard, robot, mode === 'manual' ? this.manual : new ReactiveController(), 'test-robot');
  }

  // Clamp long wall-clock gaps so a suspended tab never tries to catch up.
  advance(seconds: number) {
    this.accumulated += Math.max(0, Math.min(seconds, 0.1));
    const { fixedDt } = this.simulation.config;
    while (this.accumulated + 1e-12 >= fixedDt && !this.simulation.state.done) {
      this.simulation.step();
      this.accumulated -= fixedDt;
    }
  }

  release() { this.manual.held.clear(); }

  snapshot(): RobotSnapshot {
    const { state, trail, observation } = this.simulation;
    return { state: { ...state }, trail: [...trail], observation: { ...observation, lidar: [...observation.lidar] }, fitness: 0 };
  }
}
