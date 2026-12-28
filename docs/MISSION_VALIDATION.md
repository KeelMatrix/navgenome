# Rescue campaign validation

> Historical verification record. Screenshots, navigation, dependencies and results reflect the revision tested. See the [current reproduction steps](../CONTRIBUTING.md#local-verification).

This record describes the v2 physics engine. The v3 investigation reproduced its two curved-route discrepancies, located the first divergent ticks, and corrected the wheel-arc calculation. [Aligned replay measurements](MISSION_DIAGNOSTICS.md)

The checkout started clean at the reviewed baseline `25f4902e181bd469d1a19c4c89ad5fa9c8c51a06`. The production bundle, runner, tests and fixtures described here are from `ac2916b93784de0eb11c8e852c2c7590087dd949`. Measurements were taken on November 24, 2026. The existing Garage yard and its historical three unsuccessful reactive runs remain documented separately. [Garage validation](GARAGE_VALIDATION.md)

## Measured assignments

Each row used autonomous reactive control, policy seed 0 and a 1/60-second timestep. All six recommendations completed with zero contact steps. Unfamiliar Territory used floodplain seed 42. Power Outage capped launch charge at 27 EU even on the 80 EU extended pack. The fixture records the full blueprints, event sequence and unrounded results. [Measured mission fixtures](fixtures/mission-outcomes.json)

| Assignment | Design | Objective ticks | Simulated seconds | Energy used / left (EU) | Score |
| --- | --- | --- | ---: | ---: | ---: |
| First Response | Pocket Navigator | 278 | 4.63 | 8.910 / 33.090 | 1261 |
| Survey Sweep | Longhaul Rover | 190, 487, 774 | 12.90 | 17.129 / 62.871 | 1256 |
| Supply Run | Pocket Navigator | 187, 473 | 7.88 | 15.062 / 26.938 | 1235 |
| Narrow Passage | Gate Scout | 333 | 5.55 | 10.073 / 31.927 | 1265 |
| Unfamiliar Territory | Pocket Navigator | 238, 487 | 8.12 | 15.586 / 26.414 | 1238 |
| Power Outage | Longhaul Rover, extended | 507, 1031 | 17.18 | 22.983 / 4.017 | 1125 |
| Power Outage | Longhaul Rover, light | 507, then battery exhausted at 810 | 13.50 | 18.000 / 0.000 | 400 |
| Power Outage | Panorama Scout | 348, then battery exhausted at 465 | 7.75 | 18.000 / 0.000 | 400 |

The two Longhaul attempts froze identical geometry, controller, motor, scanner, axle, chassis and mission limits. The single battery change explains their difference in available charge. Both activated the relay at exactly the same tick and had zero contact steps. A separate geometry test found the compact disk clears the Narrow Passage gate while the standard and wide bodies cannot. That preflight refusal earns no failure score.

![Production Supply Run on tick 473, showing the robot at the field hospital, the completed depot and delivery markers, empty cargo slot, travel and charge](images/mission-supply-run.png)

## Windows x64

Windows 10 build 19045, Node 26.7.0, npm 11.4.1, V8 14.6.202.34-node.28. Production Chromium used Playwright 1.65.1 with Chromium headless shell 159.0.8154.6, revision 1255.

```powershell
npm.cmd run verify:install
npm.cmd run verify:headless
npm.cmd run verify:browser
```

| Gate | Observed result |
| --- | --- |
| Locked install | 187 packages. Lockfile SHA-256 `f64126c2dcc1f0aed28bff10d922fe63e6864583c89056939b84ba0a37ff5c77` before and after. The first sandboxed install lacked npm cache access. The authorized native run succeeded. |
| Headless | 234 tests across 19 files passed. TypeScript and Vite production build passed. The CLI executed eight measured mission cases, replayed each exactly and produced byte-identical reports on all eight retries. |
| Existing simulation evidence | Two independently produced two-layout benchmark files matched SHA-256 `d3b63b1f878cd581f787788717f8de7dc01c84ad7450b9e112b1ec8004ea8ee7`. Exact CLI replay recorded zero differences. The 0.1 EU robust fixture completed 16 evaluations in 81 ticks. Its one-layout benchmark exhausted all three batteries, then replayed exactly. |
| Production browser | 21/21 journeys passed with one Chromium worker in 1.2 minutes. Static assets, training and benchmark workers, and recorded controller loaded from loopback port 50756 under `/navgenome/`. |

### What the browser exercised

- At 390 px, keyboard deployment of the default Pocket Navigator changed both the rendered field and measured travel. Pause held the tick count fixed and requested zero animation frames. Resuming completed the beacon at tick 278. Reload retained the assignment, and reopening its exported archive in a fresh context left earned progress at zero there.
- Survey Sweep recorded three distinct inspections. Supply Run showed the kit aboard between pickup and delivery, then emptied the slot on delivery. Power Outage preserved a one-component Garage revision on the same scenario and both pinned recordings replayed exactly in Chromium.
- Cancellation, departure, restart, tab interruption, fresh-variation selection, loss of manual focus, visibility pause, delayed imports, corrupted files and import/replay without progression were exercised. Garage, Evolution and Transfer journeys also ran, including training pause, stale worker delivery and preserved benchmark rows on a mission visit.
- Successful and failed reports downloaded from the production browser were replayed with the real CLI below. The first was **exact**. The light Longhaul failure reproduced all events, status, termination, score and counters. Maximum continuous difference was `4.658829766412964e-9`, classified **within-roundoff**. The test explicitly opted in for that classification.

```powershell
node --import tsx scripts/mission.ts replay first-response.json --allow-roundoff
node --import tsx scripts/mission.ts replay empty-battery.json --allow-roundoff
```

The browser tests use unique output paths for these download names. For a focused rerun with its own production build and available loopback port, run the following command.

```powershell
npm.cmd run verify:browser -- browser/missions.spec.ts
```

### Reproducibility limits and observed mismatches

Same-runtime exact replay and cross-runtime numerical agreement are separate checks. On the Windows Chromium–Node comparison, the measured Supply Run produced a maximum continuous difference of `2.0153760033281287e-5` and the extended Longhaul return produced `3.153524460230983e-6`. Both exceeded the existing `1e-7` absolute limit. Their discrete objective events and terminal outcomes agreed. The diagnostic classified the measurements as **mismatch**. Changing an imported pickup tick by one also produced **mismatch**.

An early First Response field had a curved approach. Both runtimes completed the beacon at tick 281, but final x differed by about `2.405e-6`. The final introductory field puts the beacon ahead of the robot. Pocket Navigator actually drives 296.53 units, and the downloaded result replays exactly across the two tested runtimes. Curved and multi-stage flights remain in the campaign. The tolerance is unchanged.

The original workshop yard remains useful for finding failures. The campaign measurements apply to these frozen simulated assignments, controllers and budgets. They establish neither success on every fresh variation nor physical rescue performance.

## Other platforms and cleanup

Linux used Docker Engine 29.7.2, native Linux Chromium, and a read-only static runtime under a non-root UID. The Linux record includes exact commands, measured outcomes, limits, loopback binding, resource IDs and cleanup. [Linux verification](MISSION_LINUX.md)

The headless gate validated the locked Darwin x64 and ARM64 esbuild and Rollup packages, including Vite’s nested esbuild. Native macOS execution was **not run**.

The Windows browser and headless gates removed their unique successful scratch directories. The two inspected early browser failure directories were also removed. The retained field screenshot and measured fixture are intentional repository artifacts. The repository remained private. GitHub Actions was disabled, Pages was inactive and the repository webhook list was empty. GitHub denied the installed-app enumeration, so the effects of a push could not be fully established and the commits were kept local.
