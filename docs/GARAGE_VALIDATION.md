# Garage verification

> Historical verification record. Screenshots, navigation, dependencies and results reflect the revision tested. See the [current reproduction steps](../CONTRIBUTING.md#local-verification).

The Garage extends baseline `bcf50e0`. Application revision `2139f28` includes the shared engine, report formats, UI, training handoff, and Transfer configuration. Browser fixture revision `4033035` checks the two bodies against the same gate and waits for the exact stopped-speed reading. The measurements below used that implementation on November 23, 2026. Earlier benchmark results in [the notebook validation record](NOTEBOOK_VALIDATION.md) describe an earlier engine.

## What the starter designs did

These are three individual reactive tests on the fixed workshop yard. Each robot used its starter components, the same target and the same 1,500-step limit. Contact steps count timesteps with blocked translation.

| Robot | Build credits | Full wheel effort, EU/s | Episode end | Simulated time | EU left | Contact steps | Final distance to target |
| --- | ---: | ---: | --- | ---: | ---: | ---: | ---: |
| Pocket Navigator | 70 | 2.2430 | Step budget | 25.00 s | 0.15 | 594 | 351.94 u |
| Panorama Scout | 80 | 2.6615 | Battery | 8.65 s | 0.00 | 0 | 263.39 u |
| Longhaul Rover | 76 | 1.5675 | Step budget | 25.00 s | 50.74 | 864 | 366.47 u |

All three missed the target. The Scout traveled 195.04 units and depleted its small battery before any contact. The Rover retained most of its charge while spending 864 steps pushing against obstacles. Capacity alone did not solve the course. The compact chassis fits the 30-unit gate and the wide chassis requires the outside lane.

In the Windows production browser, the same manual forward command and balanced motors drove the 18-unit body 144 units with zero contacts in 1.80 simulated seconds. The 34-unit body stopped at 84 units. Its display showed 44 contact steps at 1.78 seconds. Continuing to command the motors against the gate exhausted the light battery at 8.03 seconds, after 419 contact steps. Over the next 200 ms of browser-clock time the completed Garage session requested zero animation frames.

Reproduce the starter measurements from the repository root after a locked install.

```powershell
node --import tsx --input-type=module -e "import {STARTERS,deriveDesign} from './src/garage/Blueprint.ts'; import {Playground} from './src/garage/Playground.ts'; import {energyRate} from './src/core/Energy.ts'; for (const bp of STARTERS) { const {robot,cost}=deriveDesign(bp); const yard=new Playground(bp,'reactive'); while(!yard.simulation.state.done) yard.simulation.step(); console.log(JSON.stringify({name:bp.name,cost,full:energyRate(robot,1,1),...yard.simulation.result()})); }"
```

## Windows x64

Windows 10 build 19045, Node 26.7.0, npm 11.4.1, V8 14.6.202.34-node.28, Playwright 1.65.1, Chromium headless shell 159.0.8154.6. The baseline had 150 passing tests.

| Command | Observed result |
| --- | --- |
| `npm.cmd run verify:install` | 187 packages installed. The script checked the frozen lock before and after. Windows checkout SHA-256 `47c9e68c4b2cfd03d830ae289b759c35f01d2f298f3cfa3584e3a7179116a5f1`. |
| `npm.cmd run verify:headless` | 181 tests across 14 files, TypeScript and Vite production build passed. Repeated two-layout benchmark JSON was byte-identical, SHA-256 `d3b63b1f878cd581f787788717f8de7dc01c84ad7450b9e112b1ec8004ea8ee7`. CLI replay reported zero differences. |
| `npm.cmd run verify:browser` | Production Chromium loaded the application, training and benchmark workers, and bundled controller under `/navgenome/`. All 15 journeys passed with one browser worker in 32.7 seconds, covering Garage, Evolution, Transfer and benchmark replay. |

The headless gate also executed a 2-candidate, 1-generation robust run with 0.1 EU, 16 completed evaluations and 81 simulation steps. A one-layout benchmark recorded battery exhaustion in 5 champion, 4 reactive and 7 random steps. Replaying the report reproduced its terminal reasons, steps, energy and other measurements exactly. Integrity digest `97cf51e535278f2faa2bdea425a4c18141ed74758a414fd02084a4418f9936ff`. CLI outputs were written to unique temporary directories.

Browser checks covered editing, driving, releases on loss of focus, pause, frozen draft isolation, storage, malformed and racing imports, named JSON export, confirmation and cancellation of a Lab handoff, and rejection of an incompatible controller. One Windows run exposed a test race. A substring assertion looking for 0.0 u/s also matched 80.0 u/s and sampled distance before the stopped snapshot. The corrected test waits for the complete speed reading. The Transfer baseline-only export retained the applied design's complete robot configuration. Stored benchmark evidence retained its own robot and action seeds. The Windows Chromium–Node benchmark fixture showed a maximum continuous difference of `3.3491005524410866e-9`; exact same-runtime replay and explicitly diagnosed cross-runtime roundoff remain separate outcomes.

## Production screenshots

The workshop at 1440 × 1000, the instrumented yard during a paused reactive drive, and the 390 px layout were inspected from the production browser.

![Pocket Navigator workbench with its scanner fan and battery labeled](images/garage-workshop.png)

![Paused Longhaul Rover test showing the gate and instrumentation](images/garage-test-yard.png)

[Open the narrow-screen workshop screenshot](images/garage-narrow.png).

## Other platforms

Linux x64 Docker used the same lockfile, bounded headless checks, a non-root static runtime, and Linux-native Chromium. The [Docker record](GARAGE_DOCKER.md) contains the exact commands, resource limits and cleanup inventory.

Native macOS **not run**. The headless gate checked locked esbuild and Rollup entries for Darwin x64 and ARM64. Windows and Linux execution are the runtime evidence for this revision.
