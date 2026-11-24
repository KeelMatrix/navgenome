# Robust training and unseen-environment assessment

NavGenome provides a sequential headless research pipeline using the same simulation, sensors, neural controller, fitness function, and genetic operators as browser experiments. Single-course training and multi-environment assessment are both available.

For ordered rescue objectives, inspection and cargo, use the [mission training workflow](MISSION_TRAINING.md). Its worker and CLI evaluate whole missions with a separate fitness contract. The navigation experiment described here measures arrival at one goal per episode.

## Reproduce the recorded experiment

Run from the repository root:

```powershell
npm.cmd run robust-train -- --seed 42 --generations 12 --population 40 --difficulty medium --output results/robust-training.json --champion-output results/robust-champion.json
npm.cmd run robust-train -- --help
```

The defaults use four training layouts: Open Field, built-in Slalom, and two procedural Slalom layouts. Every candidate sees the same four worlds, in the same order, in every generation. Each episode uses 1,500 fixed steps at 1/60 second unless goal arrival or battery exhaustion ends it earlier. The default network is the existing 13 → 14 → 2 network with 226 parameters.

Training completes before assessment begins. Four held-out worlds contain three new procedural Slalom layouts and Narrow Passages, a built-in family excluded from training. Configuration supports more holdouts, always retaining at least three procedural worlds and one excluded built-in family. Environment seeds are unique across both datasets. Environment generation and genetic operators use separate seeded PRNG streams; random baselines use a third, SHA-256-derived seed domain.

## Options and bounds

| Option | Default | Accepted values |
| --- | --- | --- |
| `--seed` | 42 | Unsigned 32-bit integer |
| `--population` | 40 | 2–200 |
| `--generations` | 12 | 1–1,000 |
| `--families` | `open-field,slalom` | 1–3 unique built-in IDs; leaves a family for assessment |
| `--difficulty` | `medium` | `easy`, `medium`, `hard` |
| `--procedural-count` | 2 | 0–16; complete training suite must contain 2–20 layouts |
| `--validation-count` | 4 | 4–32; all but one are procedural |
| `--battery` | 100 simulation energy units | 0.1–10,000 |
| `--steps` | 1,500 | 60–18,000 |
| `--mutation-rate` | 0.12 | 0–1 |
| `--mutation-sigma` | 0.25 | 0–2 |
| `--max-evaluations` | 100,000 | 1–1,000,000, including assessment and both baselines |
| `--output` | `results/robust-training.json` | Report path |
| `--champion-output` | `results/robust-champion.json` | Distinct controller path |

The maximum workload is checked before simulation:

```text
episodes = generations × population × trainingLayouts + 3 × validationLayouts
```

The runner also checks its remaining episode budget before starting each generation. Work is sequential on one JavaScript thread; there is no worker pool, external model, GPU, GUI, or persistent training service. History is capped at 1,000 generations. Procedural retries are bounded and grid allocation is limited. Output paths are overwritten by a successful run; choose distinct paths to retain multiple experiments.

The TypeScript configuration also exposes genetic and robot settings, world dimensions, safety margin, grid spacing, generation attempts, and independent dataset seeds. Each built-in world is checked at the selected robot radius plus four units of clearance. Procedural courses use the selected radius plus their configured margin. An obstructed course fails validation before training starts.

## Objective, selection, and statistics

Each candidate receives a genuine `EvaluationResult` from every simulation, including success, time, collisions, distances, stationary steps, checkpoints, and fitness. The existing episode fitness scale is unchanged. The aggregate has its own type and retains every episode:

```text
aggregateFitness = 0.7 × meanFitness + 0.3 × worstFitness
```

This penalizes poor transfer within the training suite while retaining rewards for partial progress. It does not guarantee that a controller succeeds everywhere. Invalid or nonfinite results are rejected. Shared genetic reproduction retains its stable ranking, tournament selection, elitism, uniform crossover, and bounded Gaussian mutation. A champion is replaced only by strictly higher aggregate training fitness. A tied score retains the earlier champion.

Generation logs summarize the entire evaluated population. Their mean success rate differs from the saved champion's success rate. Training summary statistics refer to the selected champion on its training suite. Held-out statistics refer to that frozen champion on the independent assessment suite. Validation never changes weights, selection, or training history.

Every baseline uses exactly the champion's sensors, physics, episode budget, and held-out worlds. Random controller seeds are stored per episode. Completion-time means include successful episodes only; failure-distance means include failures only. An empty group is `null`. Collision counts measure timesteps with blocked translation, not distinct impacts.

## Historical measurements from engine v1

These pre-battery results describe the original controller training run. The current engine measures energy and may terminate an episode earlier.

Measured on Windows 10 with Node 26.7.0 on November 18, 2026. This is one seed and four held-out layouts, not a statistical estimate across runs.

| Measurement | Training champion | Unseen champion |
| --- | ---: | ---: |
| Success | 4/4 (100%) | 1/4 (25%) |
| Mean fitness | 1,133.618 | 411.420 |
| Worst fitness | 1,116.510 | 14.850 |
| Median fitness | 1,131.672 | 247.799 |
| Mean successful completion time | 18.279 s | 18.567 s |
| Mean blocked-translation steps | 22.25 | 585.25 |
| Mean final distance on failures | — | 433.175 |

Aggregate training fitness improved from 94.633 in generation 1 to 1,128.486 in generation 10. That generation's champion remained selected through generation 12. Final population mean aggregate fitness was 292.143; mean training success was 21.875%. Neither number is the champion's success rate.

| Controller on identical held-out worlds | Success | Mean fitness | Worst fitness | Mean collisions |
| --- | ---: | ---: | ---: | ---: |
| Evolved champion | 1/4 (25%) | 411.420 | 14.850 | 585.25 |
| Reactive baseline | 2/4 (50%) | 675.552 | 54.759 | 208.75 |
| Random baseline | 0/4 (0%) | −11.586 | −52.229 | 51.75 |

The evolved champion performed well on its training layouts and failed on most unseen layouts. Training minus validation mean fitness was **722.198**, and the success gap was **75 percentage points**. The reactive baseline performed better in this assessment. No controller was reselected or retrained after observing these results.

The worst unseen layout was `slalom-v1:slalom:medium:1681882769:w960:h600:r9:m4:g12:a32`, with fitness 14.850 and 1,200 blocked-translation steps. The other unseen procedural seeds were 582326639 (success) and 2151272701 (failure). Narrow Passages seed 490252485 also failed within the budget, with fitness 454.916.

The run executed **1,932 episodes**: 1,920 training, 4 champion assessment, and 8 baseline episodes. It advanced **2,859,248 actual physics steps**. Measured generation, training, and assessment wall time was **10.086 seconds**, excluding report checking and file I/O; timing depends on machine load.

Scientific-results SHA-256:

```text
fe348abb22f63f00de99ee004a1e7ea7076cbb51f15f60745e23964e52d21a29
```

## Reports, reconstruction, and browser replay

The version-2 `navgenome-robust-report` has three parts: `scientific`, its `scientificHash`, and `performance.wallMs`. Scientific data includes complete environment definitions and accepted worlds, configuration, generator and engine versions, selection criteria, history, champion, all champion/baseline episode results (including termination reason and energy used/remaining), summaries, gaps, and exact work counts. Canonical JSON key ordering makes hashes independent of object insertion order. Timing and output paths do not enter the scientific hash.

`parseRobustReport` checks configuration, hash, exact environment reconstruction, dataset separation, architecture, robot settings, episode budgets and fitness, summary statistics, history, and counts. `instantiateEnvironment(definition)` reconstructs each recorded world without silently substituting another map. The parser verifies internal consistency; it is not a cryptographic attestation that an untrusted report was produced by an actual run. The saved configuration allows the experiment to be rerun independently.

The champion uses the version-2 controller format. Its optional `training.provenance` records all training environment IDs, the aggregate score, the report hash, and `primaryCourseRole: "replay-default"`. `training.courseId` is only the browser's default replay course. `training.seed` is the evolution seed; the report contains the actual independent environment seeds. A browser replay with that default seed is a new single-course evaluation, so its fitness need not equal the stored aggregate.

Open **Controller bench → Import** and select `results/robust-champion.json` to replay a frozen controller with its recorded sensors and battery. To inspect its termination reason, energy and fitness on Slalom seed 42, run the headless evaluator.

```powershell
npm.cmd run experiment -- --controller results/robust-champion.json --course slalom --seed 42
```

The Controller bench selects among the four built-in maps. [Transfer lab](TRANSFER_LAB.md) also replays procedural Slalom layouts, including the recorded solved and blocked holdouts, with simultaneous champion/reactive/random comparison. Reports and champion files are snapshots, not resumable population checkpoints.

## Fast reproducibility check

```powershell
npm.cmd run robust-train -- --seed 42 --generations 2 --population 4 --steps 120 --procedural-count 1 --difficulty easy --output results/robust-smoke-a.json --champion-output results/robust-smoke-a-champion.json
npm.cmd run robust-train -- --seed 42 --generations 2 --population 4 --steps 120 --procedural-count 1 --difficulty easy --output results/robust-smoke-b.json --champion-output results/robust-smoke-b-champion.json
(Get-Content -Raw results/robust-smoke-a.json | ConvertFrom-Json).scientificHash -eq (Get-Content -Raw results/robust-smoke-b.json | ConvertFrom-Json).scientificHash
```

The comparison should return `True` for two runs in the same runtime. The 36-episode workload checks reproducibility.

## Limits and validation

Geometric reachability means a collision-free path exists at the stated clearance. It does not establish that a learned policy can find that path or finish within the time budget. Training success measures familiarity with optimized layouts. Generalization measures performance on excluded layouts. These are separate claims.

The current implementation supports one procedural family, three geometric difficulty bands, a fixed feedforward network, and a fixed training suite. Curriculum, memory, NEAT, reinforcement learning, and significance analysis are outside its scope. More layouts or training time can be configured, but improved transfer must be measured rather than assumed.

Tests cover procedural identity and safe routes, real aggregate evaluation, genetic invariants, deterministic selection, dataset isolation, baseline fairness, report rejection, champion import/replay, and end-to-end repeated runs. See [PROCEDURAL.md](PROCEDURAL.md) for geometry and reachability details, and [VALIDATION.md](VALIDATION.md) for the verification record.
