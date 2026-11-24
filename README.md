# NavGenome

Build a robot, send it to a rescue beacon, and keep the flight with the hardware that flew it. Your **Garage** holds design revisions, named neural controllers and pinned flights. **Robotics Academy** uses the same simulator to teach clearance, sensing, power, mutation and evaluation. **Missions**, **Mission training**, **Evolution** and **Transfer lab** are available from the start.

## Take a first flight and keep it

1. Open **Garage** and choose **Pocket Navigator**. Its compact chassis is 18 units across. **Choose rescue mission** opens **First Response** with the current design.
2. Choose **Deploy autonomously**. The reactive controller drives from its sensors. After reaching the beacon, inspect the objective tick, elapsed time, energy and contacts. Choose **Save robot and flight**.
3. For a hardware comparison, open **Power Outage** with the recommended Longhaul Rover. Use **Revise in Garage** to fit the light battery. Fly it, inspect the tick where the charge runs out, and save that flight. Fit the extended pack and **Retry same scenario**. Compare both results and save the revision.
4. On a later visit, choose **Open personal collection**. Compare saved hardware revisions, open a compatible controller in training, or verify a pinned flight. **Milestones** reopens saved investigations. **Files** exports the collection and previews imports.
5. Choose **Start first lesson** to drive through a 24-unit gate. The five Academy experiments and three engineering challenges use measured flights. Each saved investigation keeps its frozen inputs and results.

[Personal Garage and recovery](docs/PERSONAL_GARAGE.md) · [Academy experiments and challenge rules](docs/ACADEMY.md) · [Phase 4 measurements and platform checks](docs/PHASE4_VALIDATION.md)

![Saved robot, hardware revisions and related controllers in the production Garage](docs/images/personal-garage-desktop.png)

## Train a rescue robot

1. In Garage, choose **Pocket Navigator** and **Train this robot**. Keep **Unfamiliar Territory** and the **Guided evolution** preset.
2. Choose **Run initial generation**. Inspect the best of the eight initial controllers and the reactive reference. Choose **Evolve controllers** to run four more generations.
3. Choose **Evaluate unfamiliar layouts**. On the recorded configuration the best initial controller solved 0/2 training layouts. The selected champion solved 2/2 training layouts and 3/3 separate evaluation layouts.
4. To investigate a miss, choose **Open recorded failure example**. Its champion reached the first of two posts and ran out of time on two evaluation layouts. Select a finding in the tick inspector to see the sensor readings and wheel outputs. **Rerun this configuration** opens the exact settings for a new live experiment.
5. Choose **Save controller to Garage** to name the measured champion, or **Use champion in Missions** to deploy it. **Retain controller and case** keeps a quick-access copy with the selected case. **Export trained controller** saves the complete portable evidence.

[Mission training and CLI guide](docs/MISSION_TRAINING.md) · [Training measurements and verification](docs/TRAINING_VALIDATION.md) · [Diagnostic thresholds and replay contract](docs/MISSION_DIAGNOSTICS.md)

## Play First Response

1. Start the app using the local commands below. Open **Missions** from **Garage**.
2. Leave **First Response** selected. Choose **Use recommended design**, then **Deploy autonomously**. Pocket Navigator drives to the marked beacon using its own sensors.
3. Read the flight debrief. The reference run traveled 296.53 units in 278 ticks, used 8.91 EU and completed the rescue with zero contact steps.
4. Try **Power Outage** with the recommended Longhaul Rover. Choose **Revise in Garage**, change only its battery to **Light**, then return to Missions. Compare that flight with the extended battery on the identical assignment.

Progress stays on this browser origin. Download an attempt for standalone replay or export the campaign to keep its retained evidence. Simulator results describe this model and its fixed assignments. Physical operation and safety-critical use have not been validated. [Campaign guide](docs/MISSIONS.md) · [Measured outcomes and local verification](docs/MISSION_VALIDATION.md)

## Build your first robot

1. Open **Garage** and choose Pocket Navigator, Panorama Scout, or Longhaul Rover. The disk shows the collision body. The fan shows rays from a single scanner at its center.
2. Change the motor, scanner, or battery and inspect the parts budget. A wider scan costs more energy each simulated second. A longer wheelbase turns less sharply at the same wheel speeds until the motor's turn limit applies.
3. Start a manual or reactive test. Watch energy, contacts, and distance. Pause to inspect the result. Reset and change one part to make a fair comparison.
4. Name and save your blueprint in this browser, clone it to try a variation, or export its JSON. A blueprint holds parts and appearance. Controller files hold trained neural weights and their original robot configuration.
5. Select **Use this design in Lab** to review the exact configuration. Applying it prepares a new Evolution population. Starting training is a separate action. Visiting the Garage during training pauses the existing run.

![Pocket Navigator with its collision disk, scanner fan, parts panel and test-yard controls](docs/images/garage-workshop.png)

[Garage design and energy guide](docs/GARAGE.md) · [Verification and screenshots](docs/GARAGE_VALIDATION.md)

## Run locally

Use Node.js 22.12 or later in the 22.x series, Node.js 24.x, or Node.js 26.x with npm. Windows, Linux, and macOS have locked dependencies for x64 and ARM64. See [Garage verification](docs/GARAGE_VALIDATION.md) for platforms actually exercised. Dependencies need an internet connection during installation. The app then runs locally without remote services or assets.

```sh
git clone https://github.com/KeelMatrix/navgenome.git
cd navgenome
npm ci
npm run dev
```

Open the local URL printed by Vite. Use `npm.cmd` in Windows shells if PowerShell execution policy blocks the npm wrapper. The setup commands are the same with that substitution.

```powershell
npm.cmd test
npm.cmd run build
npm.cmd run serve
```

The production build is written to `dist/`. Serve it on loopback with `npm run serve` or deploy the directory to an HTTPS static host. For a path prefix, build with `npm run build -- --base=/navgenome/` and serve with `npm run serve -- --base /navgenome/`. Benchmark report integrity checks use Web Crypto, available on HTTPS or loopback.

## Try a benchmark and replay

1. Open **Transfer lab** and run **Recorded solved** and **Recorded blocked**. Compare the champion, reactive baseline, and random baseline on each layout.
2. Open **Benchmark**, keep the recorded controller selected, choose two layouts, and start. Watch the completed counts and inspect the results by policy.
3. Select **Replay layout** on a row with an unsuccessful policy. Run the comparison to recompute the recorded outcomes. Enable **Safe route** to inspect the geometry while the controllers run from their sensors.
4. Name and save the report in **Benchmark notebook**, or export JSON to share it. Open a saved report or import JSON under **Benchmark** to replay completed layouts. The active report stays available when switching workspaces.

**Evolution** changes network weights between generations. Individual robots use fixed weights during their episodes. **Single-layout comparison** shows paths, sensors, and provisional scores as policies run. **Benchmark** reports finished rows across a frozen set of layouts. Exploratory scores and training scores describe different experiments.

```sh
npm run benchmark -- --seed 42 --difficulty medium --layouts 2 --output results/benchmark.json
npm run benchmark -- --verify results/benchmark.json
```

See [the benchmark and replay guide](docs/TRANSFER_LAB.md#benchmark-frozen-controller) for seed handling, import limits, and verification.

## First experiment

1. Open **Evolution**, keep the default Slalom course, seed 42, and population 60. Press **Start Evolution**.
2. Use **16×**, **64×**, or **Turbo** to see generations complete quickly. Speed changes the number of fixed steps, never the physics timestep. Turbo uses a dedicated Web Worker.
3. Watch the population spread out. These are independent evaluations shown together; robots do not collide with one another. Click a robot to inspect its sensors, commands, and fitness.
4. After a generation completes, select **Champion** to replay the best saved neural genome at real-time speed. Training can continue in the worker while you inspect a frozen champion.
5. Use the **Controller bench** to evaluate the champion, reactive baseline, or random baseline on another course or seed. A changed seed perturbs the starting pose; map geometry stays fixed.

The initial population has random neural weights. It has no scripted navigation policy. A successful run is not guaranteed for every configuration or course.

### Controls

| Control | Behavior |
| --- | --- |
| Start Evolution | Creates a fresh seeded population using the setup panel. |
| Pause / Resume | Preserves the current population and simulation state. |
| Stop (square below canvas) | Stops evaluation and unlocks settings. The next Start begins a new population. |
| Reset (next to Start) | Clears current training and returns to the initial seeded population. |
| Single step | Pauses and advances one fixed timestep for all active candidates. From an unstarted/stopped run it first applies the setup settings. |
| Population / Champion | Switches the canvas between actual worker snapshots and independent champion playback. |
| Playback pause / step / restart | Controls only the independent replay. |
| Drag / wheel / + / − / fit | Pans, zooms, and resets the camera. |
| Trails / Sensors / IDs | Toggles display layers without changing the simulation. |

Population size, mutation probability and strength, elite fraction, seed, episode length, LiDAR count, and range are configurable. Training settings lock while a run is active or paused. Stop to edit; Start begins a new run. Choosing a validation course never retrains or mutates the champion.

## Simulation and controllers

The engine uses continuous 2D coordinates and a fixed default `dt = 1/60` second. Differential-drive commands determine linear velocity `(right + left) / 2` and angular velocity `(right - left) / wheelbase`, with a configured angular-speed cap. Exact arc integration and movement subdivision prevent wall tunneling; colliding translation is blocked while turning remains possible.

Nine default LiDAR rays sense rectangles, circles, and boundaries across a 180° forward fan. Observations also include normalized goal distance, relative goal bearing, and the robot's linear/angular velocity. Controllers receive observations only, never obstacle geometry or mutable world state.

The neural controller is a **13 → 14 → 2** feedforward network with `tanh` activations, producing two wheel commands in `[-1, 1]`. Its 226 weights and biases form a flat numeric genome. Each hidden neuron's weights and bias come first, followed by each output neuron's weights and bias. In general:

```text
parameter count = (lidarCount + 4 + 1) × hiddenSize + (hiddenSize + 1) × 2
```

Random and reactive controllers provide independent baselines. The reactive controller steers from the same sensor observations and attempts simple stall recovery. It is not a complete maze planner.

## Evolution and fitness

All candidates in a generation face the same starting pose, map, and episode budget. Episodes end on arrival, battery exhaustion, or the step limit. After evaluating the entire population, NavGenome ranks it, records measured statistics, preserves elites unchanged, and creates offspring with tournament selection, uniform crossover, and Gaussian weight mutation.

Defaults: population 60, tournament size 4, 10% elites, 70% crossover probability, 12% mutation probability per weight, and Gaussian standard deviation 0.25. Five percent of mutation events use three times the normal standard deviation. Mutated weights are bounded to `[-8, 8]`.

Fitness lives in `src/evolution/Fitness.ts`. Let:

- `p`: normalized final progress, clamped to `[-1, 1]`.
- `q`: normalized closest approach, clamped to `[0, 1]`.
- `k`: fraction of ordered checkpoints reached.
- `c`: fraction of executed steps with blocked translation.
- `i`: fraction of executed steps with less than 0.01 units of movement, including spinning in place.
- `e`: travel distance beyond one initial goal distance, normalized and capped at 4.

```text
failure = 400p + 100q + 150k − 120c − 100i − 20e
success = 1000 + 200 × remainingBudgetFraction
               + 100 × pathEfficiency − 120c − 100i
```

Success always scores at least 780; a failure scores at most 650. Merely traveling or rotating earns no reward. Invalid numerical measurements receive −1000. The minimum-distance term alone cannot outweigh actual goal completion.

Charts show completed generations only. Mean fitness and success rate can regress. History retains the last 1,000 generations; trails are bounded. The compute-rate metric measures evaluation work and excludes deliberate worker pacing, pauses, rendering, and message transport. Headless benchmarks separately measure whole-run wall throughput.

## Saving and importing

- **Export run** downloads versioned experiment JSON: configuration, seed, course, generation, metrics, architecture, and champion.
- **Champion** in the bench exports the displayed champion with its sensor and physics settings.
- **Import** accepts a NavGenome controller or an experiment containing a champion. It pauses training and loads the champion for independent evaluation. It does not replace current training metrics.
- Completed generations autosave to browser `localStorage`. The folder button restores the saved champion after reload.

Imports validate format/version, bounds, finite weights, network dimensions, sensor compatibility, and file size. They never execute imported code. Bench baselines use the same robot settings as the loaded champion.

**Files are champion snapshots, not exact training checkpoints.** The population and PRNG evolution state are not saved. Import does not resume the original genetic run. Use the stored configuration and seed to reproduce training from the beginning. Pausing within the current page does retain the complete in-memory population.

## Headless experiments

```powershell
npm.cmd run experiment -- --course slalom --seed 42 --population 60 --generations 30 --output results/slalom.json
npm.cmd run experiment -- --controller results/slalom.json --course slalom --seed 42
npm.cmd run experiment -- --controller results/slalom.json --course maze --seed 77
npm.cmd run experiment -- --help
```

The training command verifies that its saved champion replays with exactly the evaluated fitness, then exports the experiment. Additional flags configure episode steps, mutation rate, and mutation strength. `results/` is ignored by Git.

Run a fuller benchmark with exact repeatability checks and baseline/transfer comparisons:

```powershell
npx.cmd tsx scripts/benchmark.ts --course slalom --seed 42 --population 60 --generations 30 --out results/benchmark.json
```

## Robust training across environments

Headless multi-environment evolution combines seeded procedural Slalom geometry, conservative reachability validation, and independent held-out assessment:

```powershell
npm.cmd run robust-train -- --seed 42 --generations 12 --population 40 --difficulty medium --output results/robust-training.json --champion-output results/robust-champion.json
npm.cmd run robust-train -- --help
```

Each candidate faces the same training suite. Selection uses `0.7 × mean + 0.3 × worst` episode fitness. After training, the frozen champion, reactive baseline, and seeded random baseline face identical unseen environments. The report preserves complete environment identities, genuine episode results, work counts, and a deterministic scientific-results hash. The exported controller loads through the browser Import control and labels its multi-environment provenance.

A high training score can coexist with failure on held-out layouts. See the [robust assessment guide](docs/ROBUST_TRAINING.md) for report fields, limits, and replay instructions.

## Watch a policy transfer

Open **Transfer lab** beside the Evolution workspace. A recorded generalist loads automatically when no current champion is available. Choose the recorded solved or blocked layout, then press **Run comparison** to watch the neural, reactive, and random controllers navigate the same procedural world with distinct colored trails.

Change difficulty or seed to explore fresh geometry, pause and single-step to inspect sensors, import your own controller, and export the measured comparison. Every controller uses identical physics, sensors, and episode budgets. Switching to this workspace pauses training; comparison never updates the genome. Scores remain provisional until each episode finishes.

The bundled generalist is the recorded multi-environment champion, including its failures. Run both presets to see a solved route and a blocked route with the current engine. Enable **Safe route** to compare robot trails with a verified geometric route and its clearance band. See [docs/TRANSFER_LAB.md](docs/TRANSFER_LAB.md) for controls, reproducibility, and interpretation.

## Architecture and extension

```text
src/garage/        blueprint parts, validation, browser storage, playground
src/core/          fixed-step simulation, energy, physics, collision, PRNG, shared types
src/sensors/       LiDAR and goal observations
src/controllers/   interchangeable random, reactive, and neural policies
src/environments/  fixed worlds, versioned procedural Slalom, reachability validator
src/evolution/     centralized fitness, genetic operators, generation runner
src/analytics/     statistics derived from evaluated individuals
src/experiments/   defaults, validation, versioned import/export
src/robust/        sequential suite evaluation, generalist evolution, scientific reports
src/transfer/      incremental browser comparisons using the same simulation engine
src/workers/       paced and turbo training, detached snapshots
src/rendering/     Canvas adapter and camera
src/components/    controls, inspector, metrics, plots, viewport
src/tests/         physics, sensors, genomes, evolution, persistence tests
scripts/           headless experiment and benchmark entry points
```

Add a course template in `src/environments/Course.ts`, then add its ID to the UI course options and persistence allowlist. Choose a safe spawn including seeded pose variation; ensure the robot disk fits all intended passages. Extend the connectivity tests for the new map. World dimensions and target/obstacle geometry belong to the course definition.

Add a controller by implementing `RobotController.reset()` and `act(observation)`, then pass it to `Simulation`. For future reinforcement learning, an adapter can supply actions through that same interface, advance the simulation, and collect observations and results. Physics and sensing do not depend on the genetic algorithm. ROS 2, ONNX, external telemetry, and recurrent policies can use that controller boundary; they are not integrated yet.

See [docs/ENGINE.md](docs/ENGINE.md) for coordinates, precise sensor normalization, PRNG behavior, genome layout, and extension examples.

## Current limits

- Fixed topology; no RL, NEAT, swarm interaction, rigid-body impulses, or ROS integration.
- Browser training uses one fixed seeded scenario. Multi-environment evolution runs through `robust-train`. Controller bench replays the four built-in courses; Transfer lab compares controllers on procedural Slalom layouts.
- No visual course editor. Custom dimensions, obstacles, checkpoints, and targets are defined in TypeScript.
- An immobilized robot continues drawing commanded motor energy until its battery or step budget runs out.
- Complex mazes may need memory, curriculum, a different fitness design, and larger evaluation budgets. Solvable geometry does not guarantee evolutionary success.
- The browser must remain open for training; persistence stores champions and reports rather than resumable populations.

## License

MIT. Copyright (c) 2026 KeelMatrix. See [LICENSE](LICENSE).
