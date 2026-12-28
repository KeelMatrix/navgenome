# Contributing to NavGenome

Start with a question you can answer in one small change. A failure on a new layout can be as informative as a successful run. Please include the setup, your prediction, the actual outcome and a way to repeat it. Remove personal details from screenshots and exports before sharing them.

For a bug, include the workspace, browser or Node version, course, seed and minimal steps. Discuss larger changes in an issue first. Keep pull requests focused and include a regression test or before-and-after evidence. This is a best-effort experimental project with no guaranteed response time.

## Local verification

Use Node.js 22.12+ on the 22.x line, 24.x or 26.x. On Windows use `npm.cmd` and `npx.cmd` if needed.

```sh
npm ci
npm run dev
```

Stop the dev server when finished. For a focused change, run the affected Vitest file and build. For example,

```sh
npx vitest run src/tests/discovery.test.ts
npm run build
```

For broader changes, run the following checks locally. The first command runs unit tests, a build, CLI experiments and replay checks. The browser check builds under a subpath and starts its own loopback server.

```sh
npm run verify:headless
npx playwright install chromium
npm run verify:browser
```

To preview the static site under a project path, run `npm run build -- --base=/navgenome/` followed by `npm run serve -- --base /navgenome/`. Use the exact deployment path including capitalization. Use HTTPS or loopback for browser integrity checks.

## Reproduce Discover

```sh
npm run experiment -- --course slalom --seed 7 --population 24 --generations 6 --output results/discover.json
npm run experiment -- --controller results/discover.json --course narrow-passages --seed 7
npx vitest run src/tests/discovery.test.ts
```

The CLI runs 144 evaluations before testing the saved controller. The focused test also runs the reactive and random baselines with the same robot, spawn and 1,500-tick budget per course. The random driver uses action seed 7. Simulator time is 60 ticks per second. The best first-generation robot finishes about 641 units from the Slalom target center. The winner reaches it after 857 ticks. The reactive driver takes 831 ticks. Neither solves Narrow Passages within 25 simulated seconds.

Seed 7 was selected after exploring multiple seeds. Treat this comparison as an illustration. For a broader claim, specify training and held-out layouts before selection, freeze the champion and report failures alongside successes. See [assessment design](docs/ROBUST_TRAINING.md).

## Add a driver

Try a straight-line baseline in a new test under `src/tests/`. This driver ignores its sensors and runs both wheels at half power.

```ts
import { expect, test } from 'vitest';
import { Simulation } from '../core/Simulation';
import type { RobotController } from '../core/types';
import { getCourse } from '../environments/Course';
import { DEFAULT_ROBOT } from '../experiments/ExperimentConfig';

test('straight drive on Slalom', () => {
  const driver: RobotController = {
    reset() {},
    act() { return { leftWheel: 0.5, rightWheel: 0.5 }; },
  };
  const sim = new Simulation(getCourse('slalom', 7), DEFAULT_ROBOT, driver);
  while (!sim.state.done) sim.step();
  expect(sim.result().goalReached).toBe(false);
});
```

Next, make the wheels respond to the observation passed to `act`. Keep geometry and reference paths out of the driver. Reset any driver memory between episodes. Compare against [ReactiveController](src/controllers/ReactiveController.ts) on the same conditions.

## Where changes belong

| Change | Entry point | Check |
| --- | --- | --- |
| Guided experience | [Discover](src/components/Discover.tsx) and [experiment](src/evolution/Discovery.ts) | `browser/discovery.spec.ts` |
| Sensor input and physics | [Simulation](src/core/Simulation.ts) and [engine guide](docs/ENGINE.md) | `src/tests/core.test.ts` |
| Selection and mutation | [EvolutionRunner](src/evolution/EvolutionRunner.ts) | `src/tests/evolution.test.ts` |
| New course | [Course](src/environments/Course.ts) and [clearance checks](src/environments/Reachability.ts) | Add a spawn and reachability case |
| Procedural comparisons | [Transfer guide](docs/TRANSFER_LAB.md) | `src/tests/transfer-session.test.ts` |

Keep imports bounded and versioned. Avoid silently replacing saved work. If a change affects scores or replay, document how it changes the measurements and update the corresponding tests.
