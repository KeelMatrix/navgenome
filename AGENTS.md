# Working on NavGenome

NavGenome is a TypeScript robotics simulator. The React interface, workers and command-line tools share the simulation and scoring code. Begin with the [user guide](docs/GUIDE.md) for the intended behavior and [validation guide](docs/VALIDATION.md) for reproducible results.

## Find the right entry point

Start with the smallest area that reproduces the issue. Follow inputs from the interface to the engine and check the result at the boundary where it is consumed. Unit test names below are relative to `src/tests/`. Browser tests live in `browser/`.

| Area | Source entry points | Focused checks |
| --- | --- | --- |
| Discover and navigation | `src/App.tsx`, `src/components/Discover.tsx`, `src/evolution/Discovery.ts` | `discovery.test.ts`, `browser/discovery.spec.ts` |
| Simulation, motion and energy | `src/core/Simulation.ts`, `Physics.ts`, `Collision.ts`, `Energy.ts` | `core.test.ts`, `playground.test.ts` |
| Sensors and wheel commands | `src/sensors/`, `src/controllers/` | `core.test.ts`, `transfer-session.test.ts` |
| Evolution and fitness | `src/evolution/EvolutionRunner.ts`, `Fitness.ts`, `GeneticAlgorithm.ts`, `src/workers/TrainingWorker.ts` | `evolution.test.ts`, `browser/workflows.spec.ts` |
| World generation and clearance | `src/environments/Course.ts`, `ProceduralCourse.ts`, `Reachability.ts` | `procedural.test.ts`, `reference-route.test.ts` |
| Multiple training environments | `src/robust/RobustEvolutionRunner.ts`, `RobustReport.ts`, `scripts/robust-train.ts` | `robust-evolution.test.ts`, `robust-report.test.ts` |
| Transfer, benchmarks and notebook | `src/transfer/TransferSession.ts`, `src/benchmark/Benchmark.ts`, `useBenchmark.ts`, `Notebook.ts` | `transfer-session.test.ts`, `benchmark-evidence.test.ts`, `browser/workflows.spec.ts` |
| Robot designs and test yard | `src/garage/Blueprint.ts`, `Playground.ts`, `src/components/Garage.tsx` | `blueprint.test.ts`, `browser/garage.spec.ts` |
| Academy and saved comparisons | `src/academy/Academy.ts`, `AcademyDesk.ts`, `src/personal/PersonalLibrary.ts` | `academy.test.ts`, `browser/return-loop.spec.ts`, `browser/personal-storage.spec.ts` |
| Rescue missions and diagnostics | `src/missions/MissionRunner.ts`, `MissionObjectives.ts`, `DiagnosticTrace.ts` | `mission-runner.test.ts`, `mission-diagnostics.test.ts`, `browser/curved-replay.spec.ts` |
| Mission training | `src/missionTraining/Training.ts`, `TrainingClient.ts`, `TrainingVerification.ts` | `mission-training.test.ts`, `browser/training-lifecycle.spec.ts` |
| Canvas and playback | `src/rendering/drawWorld.ts`, `src/components/SimulationViewport.tsx` | `visual-playback.test.ts` and the affected browser journey |
| Controller and experiment files | `src/experiments/ExperimentStorage.ts`, `ExperimentConfig.ts` | `persistence.test.ts`, `browser/workflows.spec.ts` |

## Preserve the experiment

- Keep shared engine modules independent of React, the DOM and Node-only APIs. The simulator advances in fixed steps. Playback speed changes scheduling. Robots drawn together are independent evaluations.
- Controllers receive sensor observations. Obstacles, reference routes, camera state and display colors belong outside the policy input. Reset driver memory between episodes.
- Select champions only from completed training generations. Keep held-out evaluation separate. Compare geometry when checking novelty. Reuse the recorded action seed for random baseline replays.
- Use the scoring function for the relevant task. Navigation fitness, mission training fitness and campaign scores answer different questions. In navigation, every success must outrank every miss.
- Treat imports as untrusted. Validate versions, dimensions, numerical bounds, geometry and work limits before replay. Recompute aggregates. A consistency hash cannot establish provenance. Keep saved evidence separate from editable drafts.
- Keep job ownership explicit across workspace changes. Cancel or pause work as the workspace requires, reject stale responses and release timers and input handlers. Keep completed benchmark rows when a run is cancelled.
- When changing physics, sensors, scoring or file formats, check recorded examples, replay classifications and the CLI. Investigate the first divergent tick before updating fixtures. Document any change in meaning or compatibility.

## Check the change

Use a supported Node.js version from `package.json`. Install locked dependencies with `npm ci` on a fresh checkout. Use `npm.cmd` and `npx.cmd` on Windows if required.

```sh
npx vitest run src/tests/discovery.test.ts
npm run build
npm run verify:browser -- browser/discovery.spec.ts
```

Substitute the relevant tests from the table. The build type-checks the project. The browser command builds and serves a production bundle under a subpath. Install Chromium with `npx playwright install chromium` if needed. Use the [full checks](docs/VALIDATION.md#run-the-checks) for changes that cross engine, storage or worker boundaries.

For documentation changes, check links, file paths and commands. Keep user instructions in the relevant guide and measurements in `docs/VALIDATION.md`. Keep generated reports in `results/` or a temporary directory. Summarize behavior changes, checks performed and remaining limitations.
