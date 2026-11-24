# NavGenome — implementation map for coding agents

NavGenome evolves small neural driving policies in a fixed-step 2D robotics simulator, then evaluates whether they transfer to unfamiliar layouts. Browser training, headless experiments, Transfer comparisons, and frozen-controller benchmarks share the same physics and scoring. Use the routes below to reach the relevant code without reading the whole application.

## Efficient working loop

1. Identify the user-visible behavior and start at the owning row in the map. Inspect that source and its nearest test; search symbols with `rg -n "symbol" src` only when the owner is unclear.
2. Trace one boundary in each direction if necessary (for example: component → benchmark hook → worker → runner). Avoid reading all controllers, environments, reports, and docs for a local UI fix.
3. Run a focused Vitest file during edits. Type-check/build when TypeScript contracts or bundles changed. Use a selected production-browser scenario only when an actual UI, worker, import, asset, or persistence flow is involved.
4. Reserve the comprehensive local verification scripts and Docker for broad engine changes, portability, packaging, or release review. A one-function fix with a meaningful focused test need not run every simulator, browser, and container check.

## Runtime architecture and boundaries

- **Interactive evolution:** `src/main.tsx` → `src/App.tsx` (training state, modes, champion replay) → `src/workers/TrainingWorker.ts` and `src/workers/protocol.ts` → `src/evolution/EvolutionRunner.ts`. Training snapshots go back to React/Canvas. Speed/Turbo change scheduling and throughput, never the fixed physics step.
- **One episode:** `src/core/Simulation.ts` obtains observations from `src/sensors/`, calls `RobotController.act()`, applies `integratePhysics()` in `src/core/Physics.ts`, and produces an `EvaluationResult`. Navigation fitness lives in `src/evolution/Fitness.ts`, campaign score in `summarizeMission`, and mission-training fitness in `src/missionTraining/Fitness.ts`.
- **Mission training:** `src/components/MissionTraining.tsx` uses an app-owned `TrainingClient` to advance `MissionTrainingWorker` one bounded grant at a time. `MissionTrainer` runs each full mission and selects parents using the existing genetic operators. Only completed training generations select a champion. The CLI uses the same trainer.
- **Genetic training:** `EvolutionRunner` evaluates a population on the same scenario; `src/evolution/GeneticAlgorithm.ts` ranks, selects, crosses, mutates, and retains elites. `scripts/experiment.ts` is the headless entry point. A saved champion is not a resumable population checkpoint.
- **Multi-environment training:** `src/robust/RobustEvolutionRunner.ts` and `Evaluation.ts` score common training suites. `RobustReport.ts` creates/validates held-out assessment evidence. `scripts/robust-train.ts` runs that workflow; validation worlds do not update the champion.
- **Transfer comparison:** `src/components/TransferLab.tsx` uses `src/transfer/TransferSession.ts` to run the frozen champion, reactive baseline, and random baseline independently with identical world/robot/budget. `ReferenceRoute.ts` draws an observer-only safe path; policies never receive it.
- **Batch benchmark:** `src/components/BenchmarkPanel.tsx` creates a frozen plan through `src/benchmark/Benchmark.ts`; `src/benchmark/useBenchmark.ts` owns the evidence and `BenchmarkWorker.ts` executes a bounded `BenchmarkRunner`. The hook lives above the Transfer view in `App.tsx`, so workspace switching does not discard completed rows.
- **Portable evidence:** `Benchmark.ts` validates and recomputes imported reports; `ReplayDiagnostic.ts` classifies replay differences; `Notebook.ts` and `BenchmarkNotebook.tsx` store selected reports locally. `scripts/benchmark-controller.ts` uses the same benchmark/replay logic.

## Task-to-file and test map

| Task | Primary files | Focused tests |
| --- | --- | --- |
| Personal Garage records, immutable revisions, import previews and transactional writes | `src/personal/PersonalLibrary.ts`, `LibraryData.ts`, `LibraryMerge.ts`, `LibraryStore.ts`, `src/components/PersonalCollection.tsx` | `personal-library.test.ts`, `personal-capacity.test.ts`, `browser/personal-storage.spec.ts`, `browser/personal-garage.spec.ts` |
| Academy flights, actions and earned challenge predicates | `src/academy/Academy.ts`, `AcademyEvidence.ts`, `src/components/Academy.tsx`, `scripts/academy.ts` | `academy.test.ts`, `browser/academy.spec.ts` |
| Frozen flight comparisons and portable investigation replay | `src/missions/Evidence.ts`, `src/components/MissionDebrief.tsx`, `PersonalReplay.tsx`, `scripts/personal.ts` | `mission-evidence.test.ts`, `browser/comparison.spec.ts` |
| Rescue assignments, seed identity, geometry and preflight | `src/missions/Plan.ts`, `MissionRunner.ts` | `src/tests/mission-plan.test.ts`, `mission-fixtures.test.ts` |
| Continuous mission stepping, inspection, cargo and scoring | `src/core/Simulation.ts`, `src/missions/MissionObjectives.ts`, `MissionRunner.ts` | `src/tests/mission-runner.test.ts` |
| Campaign saves, comparisons, portable evidence and replay | `src/missions/CampaignStorage.ts`, `Evidence.ts`, `scripts/mission.ts` | `src/tests/mission-storage.test.ts`, `mission-evidence.test.ts` |
| Mission deployment, controls and workspace departure | `src/components/Missions.tsx`, `MissionDebrief.tsx`, `src/missions/useMissionFlight.ts` | `browser/missions.spec.ts` |
| Mission fitness, candidate selection, disjoint suites, cancellation | `src/missionTraining/TrainingPlan.ts`, `Training.ts`, `Fitness.ts`, `TrainingClient.ts` | `mission-training.test.ts`, `mission-training-client.test.ts`, `browser/training-lifecycle.spec.ts` |
| Mission controller provenance, retention, verification, deploy | `src/missionTraining/TrainingArtifact.ts`, `TrainingStorage.ts`, `TrainingVerification.ts`, `scripts/mission-train.ts` | `mission-training-evidence.test.ts`, `recorded-mission-training.test.ts`, `browser/mission-training.spec.ts` |
| Aligned sensor/action/physics trace and curved replay diagnosis | `src/missions/DiagnosticTrace.ts`, `TraceFile.ts`, `src/components/MissionTraceInspector.tsx`, `scripts/mission-trace.ts` | `mission-diagnostics.test.ts`, `browser/curved-replay.spec.ts` |
| Blueprint schema, parts, conversion, and bounded local storage | `src/garage/Blueprint.ts`, `BlueprintStorage.ts` | `src/tests/blueprint.test.ts` |
| Garage workshop, manual input, and test track | `src/components/Garage.tsx`, `src/garage/Playground.ts`; `src/App.tsx` owns draft/navigation and confirms Lab handoff | `browser/garage.spec.ts` and `src/tests/playground.test.ts` |
| Energy and episode evidence | `src/core/Energy.ts`, `Simulation.ts`; follow recorded results into `Benchmark.ts`, `ReplayDiagnostic.ts`, and `RobustReport.ts` | Core, robust-report, and benchmark-evidence tests |
| Physics, collision, episode lifecycle | `src/core/Simulation.ts`, `Physics.ts`, `Collision.ts`, `types.ts` | `src/tests/core.test.ts` |
| LiDAR/goal sensing, policy input | `src/sensors/LidarSensor.ts`, `GoalSensor.ts`; `src/controllers/NeuralNetwork.ts`, `NeuralController.ts` | `core.test.ts`, relevant `evolution.test.ts` cases |
| Reactive/random policy baseline | `src/controllers/ReactiveController.ts`, `RandomController.ts`; `src/transfer/TransferSession.ts` | `core.test.ts`, `transfer-session.test.ts` |
| Fitness, selection, mutation, population snapshots | `src/evolution/Fitness.ts`, `GeneticAlgorithm.ts`, `EvolutionRunner.ts` | `evolution.test.ts` |
| Built-in/procedural courses and clearance | `src/environments/Course.ts`, `ProceduralCourse.ts`, `Reachability.ts` | `procedural.test.ts`, `reference-route.test.ts` |
| Training/held-out suite, scientific reports | `src/robust/RobustConfig.ts`, `Evaluation.ts`, `RobustEvolutionRunner.ts`, `RobustReport.ts` | `robust-config.test.ts`, `robust-evolution.test.ts`, `robust-report.test.ts` |
| Single-layout Transfer replay and safe route | `src/transfer/TransferSession.ts`, `ReferenceRoute.ts`; `src/components/TransferLab.tsx` | `transfer-session.test.ts`, `reference-route.test.ts`, `transfer-example.test.ts` |
| Benchmark plan, frozen cases, results, import | `src/benchmark/Benchmark.ts`, `BenchmarkWorker.ts`; `src/components/BenchmarkPanel.tsx` | `benchmark.test.ts`, `benchmark-evidence.test.ts` |
| Replay classification, notebook persistence | `src/benchmark/ReplayDiagnostic.ts`, `Notebook.ts`, `useBenchmark.ts`; `src/components/BenchmarkNotebook.tsx` | `benchmark-evidence.test.ts`, targeted browser test |
| Controller files/experiment import and browser storage | `src/experiments/ExperimentConfig.ts`, `ExperimentStorage.ts` | `persistence.test.ts` |
| Worker failures, switching workspaces, paused replay | `src/App.tsx`, `src/workers/TrainingWorker.ts`, `src/workers/protocol.ts`, `src/benchmark/useBenchmark.ts` | targeted `browser/workflows.spec.ts` test |
| Canvas/trails/sensors/viewport | `src/rendering/drawWorld.ts`, `src/components/SimulationViewport.tsx`, `RobotInspector.tsx` | affected simulation test and targeted browser test |

The examples are in `public/examples/generalist-controller.json`; their loading and solved/blocked replay are covered by `transfer-example.test.ts` and browser tests. Use `docs/ENGINE.md` for physics/controller semantics, `docs/PROCEDURAL.md` for generation/reachability, `docs/ROBUST_TRAINING.md` for held-out selection, and `docs/TRANSFER_LAB.md` for benchmark formats. Open the relevant document only.

## Simulation and evidence invariants

- The robot is a disk with differential-drive wheel commands. `Physics.ts` uses bounded substeps to avoid tunneling; touching a wall can block translation while allowing a turn. Controllers operate on LiDAR, goal, and velocity observations, not direct obstacle geometry.
- Default neural topology is a feedforward 13 → 14 → 2 network; the genome stores weights/biases. Weights remain fixed during an episode and change between generations via genetic operators. Simultaneously drawn robots are **independent evaluations**, not interacting agents.
- Fitness is centralized in `Fitness.ts`; successful completion must retain its clear advantage over shaped failure. Headless, training, Transfer, and benchmark paths must not create subtly different fitness formulas.
- `ProceduralCourse.ts` creates versioned seeded geometry; `Reachability.ts` checks clearance conservatively. A path existing geometrically does **not** guarantee a controller can navigate it. The safe route is read-only observer information.
- Robust training uses shared training scenarios with bounded evaluation work and a genuinely separate held-out assessment. Do not let validation results influence selection; provenance may be insufficient to claim a new layout is unseen.
- `Benchmark.ts` freezes controller, geometry, robot configuration, budgets, and action seeds. Replaying a row must pass its recorded random-policy seed to `TransferSession`, rather than deriving a fresh default. Compare only the common completed layouts; incomplete episodes are not failures and completion times apply only to successes.
- Geometry identity matters more than a seed label. Report novelty as unknown when imported-controller provenance cannot establish it.
- Imported controllers/reports are bounded untrusted data. Validate architecture, sensor dimensions, geometry, numerical results, versions, row order, and work budget before use. Recompute aggregates; a scientific hash checks consistency, not whether a claimed experiment genuinely happened.
- `ReplayDiagnostic.ts` distinguishes exact results, bounded continuous roundoff, substantive/discrete mismatch, and incompatible evidence. CLI acceptance of roundoff is opt-in. Do not widen tolerances to make a mismatch disappear or promise bit-identical floating point across engines.
- `Notebook.ts` caps saved reports at six and 512 KiB per browser origin. Quota/corruption errors must not silently evict evidence. A JSON export is the portable copy. Workspace departure cancels the active job but retains completed rows; stale worker responses must not resurrect cancelled work.
- Keep browser modules free of direct Node-only imports. `src/core/CanonicalJson.ts` is environment-neutral; runtime-specific hashing belongs in its appropriate adapter. Browser integrity checks require a secure context (HTTPS or loopback).

### Garage ownership boundaries

Keep part options and their conversion in `Blueprint.ts`. The saved file contains validated choices only. Color, preview, and observer overlays never enter controller inputs. Preserve the frozen test robot when editing a draft. Manual and reactive input both reach `Simulation.step()`. Release manual keys on loss of focus and dispose scheduling with the scene. A lab handoff requires confirmation before replacing the population.

Run `npx.cmd vitest run src/tests/blueprint.test.ts --maxWorkers=1` for storage and config changes. After a production build with the non-root base, run `npx.cmd playwright test browser/garage.spec.ts --workers=1` for the end-to-end workshop. The full headless gate exercises battery exhaustion through the CLI.

## Narrow verification commands

Use a supported Node range from `package.json`. `npm.cmd ci` or `npm.cmd run verify:install` is for a fresh/dependency-changing checkout, not every iteration. The commands below are standalone PowerShell one-liners; use `npm`/`npx` on POSIX.

| Scope | Command |
| --- | --- |
| One core test | `npx.cmd vitest run src/tests/core.test.ts --maxWorkers=2` |
| Evolution, selection, fitness | `npx.cmd vitest run src/tests/evolution.test.ts --maxWorkers=2` |
| Procedural geometry and routes | `npx.cmd vitest run src/tests/procedural.test.ts src/tests/reference-route.test.ts --maxWorkers=2` |
| Transfer behavior | `npx.cmd vitest run src/tests/transfer-session.test.ts --maxWorkers=2` |
| Benchmark/report behavior | `npx.cmd vitest run src/tests/benchmark.test.ts src/tests/benchmark-evidence.test.ts --maxWorkers=2` |
| Robust training/report | `npx.cmd vitest run src/tests/robust-evolution.test.ts src/tests/robust-report.test.ts --maxWorkers=2` |
| Type-check plus production build when relevant | `npm.cmd run build` |
| Build for a targeted non-root browser check | `npm.cmd run build -- --base=/navgenome/` |
| Run one actual browser case after the preceding build | `npx.cmd playwright test browser/workflows.spec.ts --grep "latest controller selection"` |
| Full headless integration, only if broader evidence is needed | `npm.cmd run verify:headless` |

For other browser cases, substitute an exact test title from `browser/workflows.spec.ts`. The targeted Playwright command uses the existing production static-server configuration, not the development server. `npm.cmd run verify:browser` builds and runs all browser cases with isolated outputs; use it when multiple UI flows or base-path/worker loading changed. Headless CLI changes deserve a short real invocation of the relevant script in `scripts/`, using a new task-owned output path. Docker targets exist for portability work, not ordinary feature edits.

End with the changed behavior, the narrow checks actually run, and any broader checks deliberately skipped. A locally passing fixture is not proof of physical-robot reliability.
