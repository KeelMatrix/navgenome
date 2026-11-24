import type { EpisodeObjectives } from '../core/Simulation';
import type { RobotState } from '../core/types';
import type { MissionObjective } from './Plan';

export interface MissionEvent {
  tick: number;
  kind: MissionObjective['kind'] | 'complete';
  objectiveId: string | null;
}
export interface MissionProgress {
  index: number;
  dwellTicks: number;
  cargo: string | null;
  events: MissionEvent[];
}

/** A validated linear dependency chain. Only the active objective can interact this tick. */
export class MissionObjectives implements EpisodeObjectives {
  private index = 0;
  private dwellTicks = 0;
  private cargo: string | null = null;
  private readonly events: MissionEvent[] = [];

  constructor(private readonly stages: readonly MissionObjective[]) {
    if (!stages.length) throw new Error('A mission needs an objective.');
  }

  get target() { return this.stages[Math.min(this.index, this.stages.length - 1)].region; }

  get progress(): MissionProgress {
    return { index: this.index, dwellTicks: this.dwellTicks, cargo: this.cargo, events: this.events.map(event => ({ ...event })) };
  }

  afterTick(state: Readonly<RobotState>): boolean {
    const stage = this.stages[this.index];
    if (!stage) return true;
    const inside = Math.hypot(state.x - stage.region.x, state.y - stage.region.y) <= stage.region.radius;
    if (stage.kind === 'inspect') {
      this.dwellTicks = inside && Math.abs(state.linearVelocity) <= stage.maxSpeed! ? this.dwellTicks + 1 : 0;
      if (this.dwellTicks < stage.dwellTicks) return false;
    } else if (!inside) return false;

    if (stage.kind === 'pickup') {
      if (this.cargo !== null) return false;
      this.cargo = stage.packageId;
    } else if (stage.kind === 'deliver') {
      if (this.cargo === null || this.cargo !== stage.packageId) return false;
      this.cargo = null;
    }
    this.events.push({ tick: state.steps, kind: stage.kind, objectiveId: stage.id });
    this.dwellTicks = 0;
    this.index++;
    if (this.index < this.stages.length) return false;
    this.events.push({ tick: state.steps, kind: 'complete', objectiveId: null });
    return true;
  }
}
