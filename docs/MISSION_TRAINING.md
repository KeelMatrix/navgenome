# Train a rescue controller

In **Garage**, select Pocket Navigator and **Train this robot**. In **Missions**, **Train on this mission** carries the current robot, assignment and scenario into training. Preflight shows the actual robot on the first field, scanner, network dimensions, population, generations, and the maximum number of episodes and physics ticks. **Advanced configuration** exposes seeds, genetic settings and suite sizes. Invalid configurations and robots that cannot clear a required leg block the run.

## From initial population to deployment

1. Select **Unfamiliar Territory**, layout seed 42, and **Guided evolution**. Run the initial generation. The reactive reference flies the training suite, followed by all eight seeded neural candidates. The baseline is the best of those eight.
2. Select **Evolve controllers**. The live field samples the actual candidate and scenario in the worker. Counts advance for finished candidates and episodes. One generation ranks only after all its candidates complete the same suite. **Evidence to inspect** also offers the latest finished candidate during training. Inspecting a case pauses training and recomputes the selected flight separately.
3. Select **Evaluate unfamiliar layouts**. The selected genome flies each frozen evaluation case once. The table shows the actual successful denominator, elapsed time among successes, unfinished objectives, contact steps and energy spent. The results never enter parent or champion selection.
4. Inspect a case. The tick slider, measured findings, sensor readings, wheel commands, robot position and objective events all refer to one fixed tick. The detailed trace exists only for the selected replay. [Reading a diagnostic trace](MISSION_DIAGNOSTICS.md)
5. **Use champion in Missions** restores the selected champion, trained robot and first training scenario. **Deploy autonomously** measures a new flight. A different scanner, chassis, motor, axle or battery must match the frozen physical configuration to fly these weights.

**Pause** retains the live worker, including a partially evaluated episode. Leaving the workspace or hiding its tab pauses new work. One outstanding grant of up to 1,024 fixed ticks can finish. **Stop run** preserves recorded work and the last selection from a fully evaluated generation. A stopped partial generation cannot select a new champion. **Review setup and restart** opens the configuration for a fresh population. If the worker fails, a finished champion can still be retained/exported. Reloading ends the live population.

## Two reproducible presets

Both presets use the same two training floodplains and three separate evaluation floodplains. Each mission requires reaching the field radio and then the evacuation beacon on one battery. Each candidate starts with identical hardware, spawn, geometry and per-case limits. Both tasks use a 13 → 4 → 2 neural network, eight candidates, five generations including the initial one, and an evaluation-suite seed of 271828. The published evaluation cases count as exploratory on reuse.

| Pocket Navigator preset | Genetic seed | Best initial → selected fitness | Initial → selected training successes | Evaluation successes | Work used / cap, ticks |
| --- | ---: | ---: | --- | --- | ---: |
| Guided evolution | 42 | 586.310 → 5036.794 | 0/2 → 2/2 | 3/3 | 102,493 / 110,500 |
| Failure analysis | 1 | 149.562 → 2832.813 | 0/2 → 1/2 | 1/3 | 107,254 / 110,500 |

**Open recorded failure example** opens the measured seed-1 controller at its first failed evaluation case. **Rerun this configuration → Run initial generation** starts a new live measurement. In the recording, the controller reached both posts in 1,101 ticks on one evaluation field. On the other fields it reached the radio and used the full 1,300 ticks. It recorded zero and 29 contact steps respectively. The first failure alone illustrates why a missed objective does not establish a collision cause. Different settings and starting seeds can yield different results. [Complete selection histories and measurements](fixtures/mission-training-examples.json) · [Portable seed-1 controller](../public/examples/floodplain-training.json)

## What determines selection

Mission fitness v1 compares terminal position with the **current leg**. Gap is distance to the target center less the target radius, floored at zero. The reference gap is measured from the previous target center, or the spawn for the first leg, and floored at one unit. Approach is the clipped fraction of this gap closed at termination. Dwell is the fraction of the active inspection hold completed without interruption. Charge, unused time, approach and dwell fractions are clipped to [0, 1].

```text
completed case = 1000 + 50 × remaining charge fraction + 50 × unused time fraction
failed case    = 800 × (completed stages + 0.8 × approach + 0.15 × dwell) / stages
candidate      = 2000 × successful cases + mean case fitness
```

Any additional completed mission dominates all shaping differences on the same suite. Traveling in circles, spinning or reacquiring a completed objective adds no cumulative reward. Exact fitness ties keep the earliest ranked candidate and the earlier champion. Evolution uses the shared tournament, crossover, mutation and elite operators. The campaign score measures a deployed flight. Navigation fitness measures the original single-goal experiments.

Training executes each case through the shared mission runner. Inspections require continuous dwell below the speed limit, and the robot must own a package before delivery. Advancing to another objective preserves motion, controller memory, energy and the episode clock. The neural inputs are scanner readings, current objective distance/bearing and velocity.

## What an evaluation establishes

The suite generator compares canonical physical tasks across both suites, including the spawn, obstacles, regions, completion rules, dependencies and budgets. Bounded generation rejects repeated tasks even under different seed labels. Each admitted scenario passes clearance for the frozen robot. Floodplains offer multiple layouts. The other five authored assignments offer **single-scenario training**.

First inspection of a separate, locally unexposed suite may be labeled held out from training selection. Published cases, overlap with earlier inspections, unavailable exposure history and CLI assessments receive an exploratory label. These checks apply to known local evidence. They cannot establish worldwide novelty, physical-robot performance or safety.

## Retention, export and CLI

**Retain controller and case** saves one bounded artifact and the selected case in this browser origin. A conflicting tab, unavailable storage or quota error leaves the prior entry available and offers JSON export. **Import trained controller** validates the plan, robot, architecture, genome and recorded evidence. Imported claims keep their recorded origin. Inspecting a case recomputes its flight, and CLI verification regenerates the selection history as well as the selected outcomes. Campaign credit requires a new autonomous deployment.

The versioned controller file includes frozen layouts and objectives, hardware and scanner dimensions, network and genome, seeds, fitness version, counts, selected candidates, training history, and per-case reference/training/evaluation measurements. The import limit is 384 KiB. The maximum training plan is 1,200,000 fixed ticks. Saved data contains the selected weights and evidence. Resuming the population requires the live worker.

**Save controller to Garage** retains a named champion alongside its exact hardware revision. Open **Controllers** in the personal collection to review the scanner, architecture, genome size, origin and genetic seed before reopening it in training. Mission deployments from this record freeze the saved weights. Viewing Academy cases or importing previously inspected layouts contributes to the same conservative exposure ledger. [Personal Garage](PERSONAL_GARAGE.md)

Run these standalone commands from the checkout. Choose a fresh output filename when repeating a run. CLI case indices are zero-based. To consume machine-readable stdout directly, invoke the TypeScript entry point with Node as in the last command.

```powershell
npm.cmd run mission-train -- train unfamiliar-territory --seed 42 --genetic-seed 42 --out results/guided-controller.json
npm.cmd run mission-train -- verify results/guided-controller.json
npm.cmd run mission-train -- replay public/examples/floodplain-training.json --group evaluation --case 1
npm.cmd run mission -- run unfamiliar-territory --seed 42 --controller public/examples/floodplain-training.json --out results/trained-flight.json
npm.cmd run mission -- replay results/trained-flight.json
node --import tsx scripts/mission-train.ts verify public/examples/floodplain-training.json
```

Exact replay passes by default. Cross-runtime rounding can change continuous measurements. The optional `--allow-roundoff` accepts only the existing bounded continuous category. Divergent events or terminal outcomes still fail. [Replay contract and curved-case measurements](MISSION_DIAGNOSTICS.md)

`verify` regenerates the initial population and every selected genome from seeds. Its per-genome diagnostics identify differing weights and their largest absolute difference. On the Windows samples, Chromium and Node selected the same winners at the same work counts, but four final weights differed by up to 5.55e-17. Full verification correctly returned **mismatch** (exit 1), even with roundoff enabled. `replay` executes the actual serialized weights. Use it to reproduce the exported controller's measured flight in another runtime. [Validation details](VALIDATION.md#mission-training)
