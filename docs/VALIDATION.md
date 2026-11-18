# Validation and reproducibility

NavGenome is experimental simulation software. These checks establish behavior for the tested configurations, not reliability on physical robots or arbitrary environments.

## Automated checks

The November 18, 2026 verification used Windows 10 and Node.js 26.7.0. All **134 tests across 10 files** pass. Coverage includes physics, collision handling, sensors, controllers, genetic operators, persistence, procedural reachability, multi-environment evolution, report validation, Transfer lab, and the bundled controller. Strict TypeScript checking and the Vite production build pass.

Run checks from the repository root:

```powershell
npm.cmd ci
npm.cmd test
npm.cmd run build
```

For environments that restrict configuration-loader subprocesses, run `node node_modules/vitest/vitest.mjs run --configLoader runner --maxWorkers=2`.

## Recorded experiments

The default 30-generation single-course Slalom experiment evaluated 1,800 candidates and 2,537,899 physics steps. Best fitness rose from 295.146 to 1202.858; final-generation success was 45%. Its champion reached the goal in 695 steps (11.583 simulated seconds), without collisions. Repeated training and champion replay matched exactly, excluding runtime measurements.

The multi-environment benchmark was rerun with the NavGenome engine and serialization identifiers: evolution seed 42, population 40, 12 generations, medium difficulty, four training worlds, four held-out worlds, and 1,500-step episodes. It completed 1,932 evaluations and 2,859,248 physics steps. The selected champion succeeded on all training worlds and one of four holdouts; reactive and random baselines succeeded on two and zero holdouts respectively.

Scientific-results SHA-256:

```text
fe348abb22f63f00de99ee004a1e7ea7076cbb51f15f60745e23964e52d21a29
```

Two independent smoke runs each completed 36 episodes and 4,320 steps with identical scientific-results hashes:

```text
cc5da4876ea28dad753854d067801bb2b9f40201c2dccb2e230276b49834ad5e
```

See [ROBUST_TRAINING.md](ROBUST_TRAINING.md) for commands, full measurements, and hash semantics. Generated reports belong in the ignored `results/` directory. The bundled controller is distributed in `public/examples/` and reproduces its recorded solved and blocked Transfer lab outcomes in automated tests.

## Browser behavior

Browser verification covers training start/pause/resume/stop/reset, speed controls, fixed stepping, champion replay, imports, exports, autosave, camera controls, and keyboard operation of the help dialog. Controller imports preserve sensor settings and episode budgets. Invalid imports display errors without replacing the active controller.

Transfer lab pauses Evolution training and compares independent controllers under the same physics, sensors, and budget. Changing the environment rebuilds the comparison; unapplied seed edits disable Run, Step, and Export. Partial exports explicitly identify unfinished episodes. Switching back to Evolution retains its paused population.

Desktop (1600 × 1000) and mobile (390 × 844) layouts have been inspected without horizontal overflow. Safe route shows a distinct dashed reference and clearance band, recomputed when the environment changes. Comparison exports at fixed step 1 are byte-for-byte identical before and after toggling this observer-only overlay.

## Interpretation limits

Geometric reachability and controller success are separate measurements. The tested champion fails on some solvable layouts. A single seed or a few held-out worlds do not establish statistical significance or general navigation ability.

Persistence saves champions, settings, and measurements; it does not save complete populations or exact resumable training state. Browser storage is local to its origin. Runtime and throughput depend on machine load.
