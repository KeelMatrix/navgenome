# Transfer lab

Transfer lab compares a saved neural controller with the reactive and random baselines on a procedural Slalom layout. Open **Transfer lab** from the workspace switch. Entering it pauses Evolution training and its champion playback; it does not train a new controller. The existing training population remains available when returning to Evolution.

## Fair comparison

The champion, reactive baseline, and random baseline run separate, genuine `Simulation` episodes. Every episode uses the same generated geometry, spawn pose, target, robot configuration, sensors, fixed timestep, and maximum step budget. A logical comparison step advances every unfinished episode once. A successful robot stops while other episodes continue toward their own termination conditions.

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

The bundled controller comes from a recorded 12-generation, population-40 experiment with evolution seed 42. Its selected generation-10 champion succeeded on all four training environments. On the four recorded independent holdouts, champion/reactive/random success rates were 25%/50%/0%; those measurements describe that report, not future Transfer lab runs. Provenance and the scientific-results hash are included with the example.

Example outcomes are demonstration observations. Repeatedly inspecting layouts and choosing policies after seeing their scores turns those layouts into exploration data; they are no longer untouched holdouts for a later scientific claim. Reserve new environment seeds for final assessment with the headless robustness workflow.

One layout, one random action seed, or one controller comparison does not establish statistical significance or general navigation ability. Geometric solvability, training success, and successful transfer are distinct. Failures remain useful measured results.

Implementation: `src/transfer/TransferSession.ts`, `src/components/TransferLab.tsx`. Headless research workflow: [ROBUST_TRAINING.md](ROBUST_TRAINING.md).
