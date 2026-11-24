import type { MissionTrainer, TrainingSnapshot } from './Training';
import type { TrainingPlan } from './TrainingPlan';

export type TrainingRequest =
  | { job: number; command: 'baseline'; plan: TrainingPlan }
  | { job: number; command: 'advance' | 'evolve' | 'evaluate' | 'cancel' };

export type TrainingReply =
  | { job: number; type: 'progress'; snapshot: TrainingSnapshot; preview: ReturnType<MissionTrainer['preview']> }
  | { job: number; type: 'error'; message: string };

export function activePhase(phase: TrainingSnapshot['phase'] | undefined) {
  return phase === 'baseline' || phase === 'evolving' || phase === 'evaluating';
}
