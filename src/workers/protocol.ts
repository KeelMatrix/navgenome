import type { EvolutionSnapshot, ExperimentConfig } from '../core/types';
export type TrainingSpeed = 1 | 4 | 16 | 64 | 'turbo';
export type TrainingCommand = { type: 'init'; config: ExperimentConfig; runId: number } | { type: 'run'; speed: TrainingSpeed } | { type: 'pause' } | { type: 'step' };
export type TrainingMessage = { type: 'snapshot'; snapshot: EvolutionSnapshot; running: boolean; runId: number } | { type: 'error'; message: string; runId: number };
