import type { EvaluationResult, ExperimentConfig, NetworkArchitecture, RobotConfig, World } from '../core/types';

export type Difficulty = 'easy' | 'medium' | 'hard';
import type { BuiltinCourseId } from '../environments/Course';
export type { BuiltinCourseId };
export interface GenerationParameters { width: number; height: number; robotRadius: number; safetyMargin: number; gridSize: number; maxAttempts: number }
export type EnvironmentDefinition =
  | { kind: 'builtin'; id: string; family: BuiltinCourseId; seed: number; generatorVersion: 'builtin-v1' }
  | { kind: 'procedural'; id: string; family: 'slalom'; seed: number; difficulty: Difficulty; generatorVersion: 'slalom-v1'; parameters: GenerationParameters };
export interface EnvironmentInstance { definition: EnvironmentDefinition; world: World; attempts: number; clearanceRadius: number; reachable: boolean }
export interface EnvironmentEvaluation { environmentId: string; result: EvaluationResult; controllerSeed?: number }
export interface EvaluationStatistics { environmentCount: number; successes: number; successRate: number; meanFitness: number; worstFitness: number; medianFitness: number; meanCompletionTime: number | null; meanCollisions: number; meanFailureDistance: number | null }
export interface AggregateEvaluation { fitness: number; meanFitness: number; worstFitness: number; medianFitness: number; successRate: number; results: EnvironmentEvaluation[] }
export interface RobustIndividual { id: string; genome: number[]; result: AggregateEvaluation | null }
export interface RobustChampion { id: string; genome: number[]; architecture: NetworkArchitecture; robot: RobotConfig; generation: number; evaluation: AggregateEvaluation }
export interface RobustGenerationStats { generation: number; best: number; mean: number; median: number; worst: number; meanSuccessRate: number; evaluatedCandidates: number; evaluatedEpisodes: number; physicalSteps: number }
export interface RobustExperimentConfig {
  evolution: ExperimentConfig; generations: number; difficulty: Difficulty; trainingFamilies: BuiltinCourseId[];
  proceduralCount: number; validationCount: number; environmentSeed: number; validationSeed: number;
  generator: GenerationParameters; maxTotalEvaluations: number;
}
