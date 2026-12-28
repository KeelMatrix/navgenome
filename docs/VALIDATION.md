# Validating NavGenome

Use this page to repeat the local checks and interpret the results. A successful run establishes how this simulator behaved under a specified configuration. It cannot establish physical robot safety, general navigation ability or how much people enjoy the app.

## Run the checks

From the repository root, use Node.js 22.12+ in the 22.x series, 24.x or 26.x with npm. On Windows, substitute `npm.cmd` and `npx.cmd` if PowerShell blocks the script wrappers.

```sh
npm run verify:install
npm run verify:headless
npm run verify:generalist
npx playwright install chromium
npm run verify:browser
```

- **Install** runs `npm ci`, which replaces the local dependency tree, and checks that the lockfile hash stays unchanged. Run it on a fresh checkout or after dependency changes.
- **Headless** checks the lockfile for platform binaries, runs Vitest and the production build, generates the same two-layout benchmark twice and compares the bytes. It verifies the Discover fixture and table, report replay, battery exhaustion under all three policies, campaign fixtures, training regeneration, personal collection checks and a seeded mutation.
- **Generalist** repeats the [recorded training experiment](ROBUST_TRAINING.md#reproduce-the-recorded-experiment) and compares the scientific hash and champion with the bundled example. Frozen replay in the unit suite checks two outcomes independently of this retraining step.
- **Browser** builds for `/navgenome/`, serves the result on loopback and runs Playwright in Chromium. The suite covers keyboard navigation, small screens, worker lifecycle, cancellation, storage recovery, file imports and replay. Failed runs retain diagnostic artifacts at the path printed by the script.
- **Dependencies** can be checked separately with `npm audit`. This needs registry access. Record the date and lockfile when reporting results because advisory data changes.

For a focused check, use a test file from the [project map](../AGENTS.md). For example, `npx vitest run src/tests/discovery.test.ts` verifies the simulation and `npm run verify:browser -- browser/discovery.spec.ts` exercises the corresponding interface.

## Platform coverage

The earlier release preparation for [3bf7ddb](https://github.com/KeelMatrix/navgenome/commit/3bf7ddbfe0227b8faee1b66894ba5395e117a1b5) used a clean source copy on Windows x64 with Node 26.7.0. The frozen install, 317 tests in 31 files, production build, CLI checks and 44 Chromium journeys passed. The audit reported zero findings on that lockfile after the Vitest update.

Earlier revisions passed Linux x64 container checks. The current lockfile check covers native dependencies for Windows, Linux and macOS on x64 and ARM64. The current verification covers Windows x64. No current macOS, ARM64, Firefox or WebKit result is claimed.

To repeat the Linux checks with Docker, build the verification stage and the unprivileged static runtime separately. Run the last command in a terminal you can stop when finished.

```sh
docker build --target verification -t navgenome-verify .
docker build --target runtime --build-arg BASE=/navgenome/ -t navgenome-preview .
docker run --rm --read-only -p 127.0.0.1:4173:4173 navgenome-preview
```

Open [the local preview](http://127.0.0.1:4173/navgenome/). The Docker verification stage runs the headless checks. Browser verification is a separate command.

## Engine v4

After the maintainer review, Windows x64 with Node 26.7.0 passed 326 tests, the headless CLI checks and 46 Chromium journeys against the production build. The browser suite checks that resuming training after import exports the evolved champion and sends the same weights to Transfer lab. The generalist regeneration check reproduced the scientific hash and controller. Two earlier v4 runs of the 20-seed study produced identical JSON.

Positive yaw is clockwise in screen coordinates. A faster left wheel increases yaw. Manual controls, reactive steering and the neural output mapping use that convention. Recompute wheel-level evidence with v4. The earlier v2 curved-route fixture remains a historical diagnostic.

The [transfer study](ROBUST_TRAINING.md#transfer-across-training-seeds) separates layout changes from new course families and records five random action seeds per layout.

## Discover

Run `npm run verify:discover` to retrain the demonstration, replay the winner and run both baselines. It checks the [measurements](fixtures/discovery.json) and the table below. After an intentional change, regenerate both with `npm run verify:discover -- --write` and review the diff. The [CLI comparison](../CONTRIBUTING.md#reproduce-discover) also exports the winner. The seed was selected to illustrate improvement followed by failure.

<!-- discover:start -->
Evolution and starting pose use seed 7. The random driver uses a separate action seed, 2769414580. Each attempt has a 1500-tick limit.

Successes per generation (out of 24 drivers) were 0, 0, 0, 0, 0, 1.

| Driver | Slalom | Narrow Passages |
| --- | --- | --- |
| Frozen winner | Goal at tick 857, 0 contact steps | Time limit at tick 1500, 23 contact steps |
| Reactive | Goal at tick 831, 0 contact steps | Time limit at tick 1500, 146 contact steps |
| Random, action seed 2769414580 | Time limit at tick 1500, 0 contact steps | Time limit at tick 1500, 0 contact steps |
<!-- discover:end -->

The second course uses the frozen winner. The hand-written driver was faster on Slalom. For comparisons across several layouts, follow [multi-environment training](ROBUST_TRAINING.md) and keep evaluation layouts separate from selection.

## Garage and Academy

In [Garage](GARAGE.md), select each unmodified starter and run the reactive driver on the workshop test yard. The target and 1,500-tick limit stay fixed. Contact steps count ticks with blocked translation. Distance is measured to the target center. EU denotes simulated energy units.

| Starter | End | Ticks | EU left | Contact steps | Distance |
| --- | --- | ---: | ---: | ---: | ---: |
| Pocket Navigator | Time limit | 1,500 | 0.15 | 594 | 351.94 |
| Panorama Scout | Battery | 519 | 0 | 0 | 263.39 |
| Longhaul Rover | Time limit | 1,500 | 50.74 | 864 | 366.47 |

The Academy gate is a different field. Choose **Try the gate** and keep the compact body. The balanced, eco and sprint motors finish in 333, 485 and 243 ticks respectively, each without contact. See the [Academy measurements](fixtures/academy-outcomes.json) for the remaining lessons.

To verify persistence, save the first result, change only the motor, run again and save the comparison. Reload, open Garage and reopen the comparison. Check that replay uses the saved design even after editing the draft. The [return journey](../browser/return-loop.spec.ts) and [storage tests](../browser/personal-storage.spec.ts) also cover interrupted work, concurrent edits and recovery from a failed write.

## Rescue missions

The [eight campaign cases](fixtures/mission-outcomes.json) use reactive driving at 60 ticks per simulated second. Run `npx vitest run src/tests/mission-fixtures.test.ts` to compare against the fixture. All six recommended designs finish without contact. Unfamiliar Territory uses field seed 42.

| Assignment | Design | End tick | EU used | Outcome |
| --- | --- | ---: | ---: | --- |
| First Response | Pocket Navigator | 278 | 8.910 | Complete |
| Survey Sweep | Longhaul Rover | 774 | 17.129 | Complete |
| Supply Run | Pocket Navigator | 473 | 15.062 | Complete |
| Narrow Passage | Gate Scout | 333 | 10.073 | Complete |
| Unfamiliar Territory | Pocket Navigator | 487 | 15.586 | Complete |
| Power Outage | Longhaul Rover, extended battery | 1,031 | 22.983 | Complete |
| Power Outage | Longhaul Rover, light battery | 810 | 18.000 | Battery exhausted |
| Power Outage | Panorama Scout | 465 | 18.000 | Battery exhausted |

Power Outage caps starting charge at 27 EU. Changing only Longhaul Rover’s battery shows why reaching the relay does not guarantee enough charge for the return leg.

## Mission training

The [recorded training examples](fixtures/mission-training-examples.json) use Pocket Navigator on Unfamiliar Territory, eight candidates per generation and five generations. The training layouts use seeds 42 and 2581720956. Three separate layouts evaluate the frozen champion. Both reactive reference runs completed the training layouts.

| Genetic seed | Selected driver | Training successes, initial → final | Evaluation successes | Total ticks |
| ---: | --- | --- | --- | ---: |
| 42 | g5-r7 | 0/2 → 2/2 | 3/3 | 102,493 |
| 1 | g3-r4 | 0/2 → 1/2 | 1/3 | 107,254 |

On evaluation field 1450100491 the seed-1 driver reached the radio at tick 832, then missed the evacuation beacon at the 1,300-tick limit with zero contacts. Reproduce the case with the [mission training commands](MISSION_TRAINING.md). It illustrates why contact counts alone cannot measure success.

## Replay and maintenance

Replaying a frozen controller tests its behavior. Regenerating training also tests selection and weights. Small floating-point differences between runtimes can affect one check without affecting the other. Report exact matches, bounded roundoff, substantive differences and incompatible versions separately. Preserve the original report when investigating a mismatch.

- For missions, compare the first divergent sensor, wheel command and physics sample using the [diagnostic guide](MISSION_DIAGNOSTICS.md) and [curved-route fixture](fixtures/curved-replay-v2.json).
- For [benchmarks](TRANSFER_LAB.md), use only common completed layouts, preserve the random policy seed, report success counts and compute arrival times from successes. A cancelled row is incomplete.
- For a regression, include the revision, runtime, configuration, expected and observed values, and smallest reproducing command. Update the affected section here when measurements change. Explain fixture changes and keep historical numerical evidence tied to its engine version.
