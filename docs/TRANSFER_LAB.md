# Transfer lab

Transfer lab compares a saved neural controller with the reactive and random baselines on a procedural Slalom layout. Open **Transfer lab** from the workspace switch. Entering it pauses Evolution training and its champion playback; it does not train a new controller. The existing training population remains available when returning to Evolution.

## Fair comparison

The champion, reactive baseline, and random baseline run separate, genuine `Simulation` episodes. Every episode uses the same generated geometry, spawn pose, target, robot configuration, sensors, fixed timestep, and maximum step budget. A logical comparison step advances every unfinished episode once. Each episode stops on goal arrival, battery depletion, or the final budgeted step. Every policy starts with the same battery capacity. Its own sensor settings and wheel commands determine energy use.

The robots share a drawing, not physical interactions: they do not collide with each other. Trails, sensor readings, wheel commands, and scores come from their actual simulation state.

A loaded controller supplies the common robot configuration. Without one, the session runs the two baselines using default robot settings. Controller imports are validated, cloned, and frozen. Comparison does not mutate weights, select another champion, or retrain a policy.

## Controls and controller files

The workspace opens paused on medium difficulty, seed `582326639`, at 4× speed. It uses the available controller from Evolution; when none is supplied, it loads the bundled measured generalist at `public/examples/generalist-controller.json`.

- **Import controller** accepts a NavGenome controller JSON or an experiment containing a champion. **Load recorded generalist** selects the bundled example.
- Choose **easy**, **medium**, or **hard**. Enter an unsigned 32-bit seed and press **Apply**; editing the seed pauses playback and disables simulation/export controls until it is applied. **New layout** advances the seed deterministically. Applying a layout resets all episodes.
- **Run comparison**, **Pause**, **Restart comparison**, and **Advance one comparison step** control actual simulation steps. **Run again** restarts a completed comparison. Speeds **1×**, **4×**, and **16×** change the number of fixed steps, not the physics timestep.
- Select **Champion**, **Reactive**, or **Random** to inspect its telemetry. **Sensors** displays real range readings; trail and body colors identify each policy.
- **Export comparison** saves the current state at any time. Its filename ends in `partial.json` or `complete.json`. **Reproduce this comparison** exposes the exact environment identity and random action seed.

The medium sample seeds are `582326639` (recorded generalist solved), `1681882769` (recorded generalist blocked), and `42` (fresh-layout shortcut). Sample labels describe the bundled controller's recorded behavior; an imported controller may behave differently. Leaving Transfer lab stops its playback. Returning creates a new comparison from the controller available in Evolution.

**Safe route** shows an optional observer-only reference from spawn to target center. It simplifies the validator's route using shortcuts checked with the same robot radius and safety margin. The dashed centerline and surrounding clearance band are distinct from robot trails; the accompanying note reports polyline length, robot radius, and margin. This is one feasible geometric route, not a shortest, fastest, or fitness-optimal path. Robots can finish upon entering the target region, so its length is not a minimum required travel distance. Toggling the overlay does not reset episodes or supply route information to controllers.

Live scores are provisional until that episode ends. The comparison is complete only when every policy has finished. The export records the exact environment, robot settings, controller, random action seed, per-policy results, and explicit overall/per-policy `complete` flags. Interpret an incomplete export as a snapshot, not a completed benchmark.

## Exact reproduction

Procedural identity includes family, layout seed, difficulty, generator version, world dimensions, robot radius, safety margin, grid size, and generation-attempt limit. The session reconstructs the environment from this definition and rejects a supplied world whose geometry or metadata differs. Generator reachability checks establish a conservative geometric route; they do not provide that route to any controller.

The training-record badge compares exact environment IDs. An absent ID does not prove unseen geometry: changing validation or retry parameters can change identity without changing the generated obstacles.

The interactive random baseline uses:

```ts
randomSeed = (layoutSeed ^ 0x54524e53) >>> 0;
```

This action-seed namespace is separate from environment generation and genetic randomness. It also differs from the headless robustness report's hashed baseline-seed namespace. Identical layout and controller inputs reproduce an interactive comparison, but its random trajectory should not be expected to match a headless report that used another action seed. Read the exported `randomSeed` when comparing results.

## Interpreting results

The bundled controller was regenerated using the [default robust experiment](ROBUST_TRAINING.md) on engine v4 with a 100 EU battery. Its weights were selected at generation 10 of 12, with population 40 and evolution seed 42.

The v2 rows are archived measurements. The v4 rows use the current Transfer session on Windows x64 with Node 26.7.0. Both medium layouts have a 1,500-step limit.

| Replay engine | Layout seed | Termination | Steps | Energy used (EU) | Navigation fitness |
| --- | ---: | --- | ---: | ---: | ---: |
| v2 | 582326639 | Goal | 1,114 | 30.94338259140099 | 1135.2312813096346 |
| v4 | 582326639 | Goal | 1,114 | 30.943382591401047 | 1135.2312813096348 |
| v2 | 1681882769 | Step limit | 1,500 | 39.74034152245417 | 14.850356502341668 |
| v4 | 1681882769 | Step limit | 1,500 | 39.7403415224542 | 14.850356502342152 |

The v4 robot reached the goal with zero contact ticks on the solved layout. On the blocked layout, translation was blocked during 1,200 ticks. Run `npx vitest run src/tests/transfer-example.test.ts` to replay the frozen weights on both layouts. This checks the two recorded outcomes without training.

Run `npm run verify:generalist` to [repeat the training experiment](ROBUST_TRAINING.md#reproduce-the-recorded-experiment). It recomputes the scientific hash from the new report, compares it with the bundled provenance and compares the regenerated weights and controller metadata with the published file. Exact regeneration can depend on the JavaScript runtime.

Example outcomes are demonstration observations. Repeatedly inspecting layouts and choosing policies after seeing their scores turns those layouts into exploration data; they are no longer untouched holdouts for a later scientific claim. Reserve new environment seeds for final assessment with the headless robustness workflow.

One layout, one random action seed, or one controller comparison does not establish statistical significance or general navigation ability. Geometric solvability, training success, and successful transfer are distinct. Failures remain useful measured results.

Implementation: `src/transfer/TransferSession.ts`, `src/components/TransferLab.tsx`. Headless research workflow: [ROBUST_TRAINING.md](ROBUST_TRAINING.md).

## Benchmark frozen controller

Use **Import controller** or **Load recorded generalist** to pick a controller. A champion from Evolution is selected when available. Open **Benchmark**, select difficulty, master seed, and one to eight layouts, and check the planned work before starting. The hard maximum is 24 episodes and 432,000 physics steps. Actual work can end sooner when a policy reaches the goal.

The benchmark freezes the selected genome, architecture, sensors, robot settings, episode budget, layouts, and action seeds. A single worker runs the three policies on each layout. Changing inputs prepares the next run. Evolution stays paused in Transfer lab, and single-layout playback pauses while the batch runs.

The table publishes a layout once all three policies finish. Success denominators count these same completed layouts for every policy. Mean completion time uses only successes. Collision steps count blocked physics steps. Mean failure distance uses final distances from unsuccessful episodes. Cancelling stops the worker and preserves its last published completed rows. An export during execution marks the report incomplete.

Seed roles:

| Seed | Purpose |
| --- | --- |
| Master seed | Produces the suite's layout seeds and a separate action seed sequence. |
| Layout seed | Reconstructs procedural geometry under the recorded generator version. |
| Random action seed | Initializes the random policy for one episode. A report replay always uses the stored value. |

A default single-layout comparison derives its action seed by XORing the layout seed with its own constant. Robust training assessment uses a separate SHA-256-derived seed domain. Neither derivation is substituted for a recorded benchmark seed.

### Inspect failure and export evidence

Select **Replay layout** on any completed row. Transfer lab opens the frozen scenario, including its controller, geometry, and random action seed. Run the comparison to verify all three outcomes, or pause and step through a failure. **Safe route** remains a geometric overlay for the viewer. Use **Export comparison** for that layout or return to **Benchmark** to export the full evidence.

Benchmark JSON version 2 records battery capacity, energy used, energy remaining, and the termination reason alongside engine and generator versions, complete environment definitions and generated geometry, frozen controller and robot settings, per-layout random action seeds, raw completed outcomes, completion status, and a summary derived from those outcomes. Earlier benchmark formats are rejected. The import limit is 1 MB. The importer bounds JSON depth, collection sizes, geometry generation, numerical values, and replay work. It reconstructs each environment, checks the starting distance, feasible travel, first arrival, energy balance and fitness, and recomputes the summary. These checks can reject impossible measurements without certifying the entire trajectory.

Imported measurements stay labeled **Imported** until a replay recomputes that layout's outcomes. The SHA-256 integrity field detects changes to the canonical report. A fabricated report can have a valid hash, so use replay to verify its claims. The browser and CLI compare outcome values exactly. Numerical differences across JavaScript engines or versions can affect floating-point math and policy decisions. Rerun in the original runtime when exact equality is required.

### Headless benchmark and verification

Run from the repository root. Use npm.cmd for these commands on Windows if needed.

~~~sh
npm run benchmark -- --help
npm run benchmark -- --controller public/examples/generalist-controller.json --difficulty medium --seed 42 --layouts 2 --output results/benchmark.json
npm run benchmark -- --verify results/benchmark.json
npm run benchmark -- --verify results/benchmark.json --allow-roundoff
~~~

The CLI prints JSON to standard output when no output file is specified. Verification reruns the report's completed layouts using their frozen settings and recorded seeds. It exits nonzero when outcomes differ or when the report has no completed layouts. For cross-runtime comparisons, `--allow-roundoff` checks all discrete outcomes exactly and allows an absolute difference of at most `1e-7` in distances and fitness. The output distinguishes exact verification from a match within rounding tolerance and reports the maximum observed difference.

These reports are exploratory. The suite rejects duplicate obstacle geometry regardless of ID, obstacle ordering, or starting-pose jitter. Training overlap checks reconstruct the controller's recorded training environments when sufficient provenance is available. **Outside recorded training geometry** describes that comparison only. **Training geometry unknown** means novelty cannot be established. A held-out evaluation requires a suite isolated from controller selection and tuning. Use the independent assessment in [Robust training](ROBUST_TRAINING.md) for that workflow.

### Keep and reopen evidence

Transfer lab keeps the current report, completed rows, and selected layout when you switch to Evolution and back. If a benchmark is running, choose **Stay in Transfer lab** or **Cancel benchmark and leave**. Cancelling stops the worker and retains its completed prefix. This workspace state lasts until the page reloads or a new benchmark or report replaces it.

Use **Benchmark notebook** to name and **Save current report** after a benchmark finishes or stops. You can also import a report and save it under a name. The notebook holds up to six reports and 512 KiB of serialized data per browser profile and site origin. The **Open** button loads the frozen controller and scenarios without starting a worker. **Export** downloads portable JSON, and **Remove** deletes just that saved entry. Your active report remains available if browser storage is unavailable, full, or corrupt. Use JSON export to move evidence across origins or devices and to back it up.

A saved or imported report carries the original evidence and its provenance. Opening it does not establish a replay match. Select **Replay layout** and run the comparison to recompute that layout. Report values remain intact even when replay differs.

### Read replay diagnostics

The browser and CLI share the same diagnostic rules. Exact means that all reported outcomes match. A rounding difference is shown separately when discrete outcomes agree and each continuous difference is at most 1e-7. Larger differences and changes to discrete counts are mismatches. Each diagnosis can show up to eight differences, with the policy, field, recorded and recomputed values, absolute difference, and allowance.

A replay requires the same frozen suite and layout order, robot and sensor settings, episode budgets, controller weights and architecture, and random action seeds. The master seed alone establishes none of these. A saved suite's explicit action seeds are authoritative, including seeds that differ from the generator's usual defaults. Incompatible evidence and reports without completed rows cannot be exactly verified.

The CLI exits successfully by default only for exact verification. Use --allow-roundoff to accept the separate rounding classification. The output reports both whether the run was accepted and whether it verified exactly.

The notebook stores evidence for individual replay. A fair paired controller comparison would additionally require identical complete environments, robot settings, episode budgets and baseline seeds. Completion times are comparable for a pair only when both controllers reached the goal. Repeated tuning against an exploratory suite does not make it held out.
