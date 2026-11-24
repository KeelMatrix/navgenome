# Personal Garage and Robotics Academy validation

Measured on 2026-11-24 in the private KeelMatrix/navgenome checkout. Work began on clean local `main` at `ce9a3030ddf38d4fb5ff762cb4286b41cc6e52d5`. The final application and verification source is `5e1faed3623f0a9b714e087108a645c6fae5bf2c`. Later commits update documentation.

## Evidence a player can reproduce

| Experiment | Actual result |
| --- | --- |
| Fit through the route | Compact Gate Scout completed Narrow Passage in 333 ticks using 10.073 EU. The 24-unit gate rejects a standard 26-unit body at preflight. |
| See the problem | A 90° fan and a 270° fan both completed collection and delivery in 473 ticks. The wider scanner used 15.381 EU against 14.743 EU for the narrower scanner. |
| Power is not everything | Both designs completed the three Survey Sweep holds. Eco used 17.129 EU in 774 ticks. Sprint used 18.810 EU in 520 ticks. Both recorded zero contacts. |
| What evolution changed | On the same field, the best initial controller timed out at tick 1,300. The selected parent finished in 895 ticks with zero contacts. A single seed-7 mutation changed 8 of 66 parameters. Its offspring finished in 1,066 ticks with 187 contact steps. |
| Training is not generalization | The selected weights reached both targets on training field 42. On published field 1450100491 the controller reached the radio at tick 832 and missed the evacuation beacon at tick 1,300 with zero contacts. Both Academy cases are exploratory. |
| Reserve power | Longhaul Rover with an extended pack completed both objectives using 22.983 EU in 1,031 ticks. The light pack ran out at tick 810 after reaching the relay. |
| Personal record across eligible motors | On the same gate, the compact eco, balanced and sprint designs completed in 485, 333 and 243 ticks, all with zero contacts. Campaign scores were 1,242, 1,265 and 1,279. Reload retained all three flights and the sprint record. |

Reproduce the bounded experiments with the command below. The measurements and conditions are recorded in the [fixture](fixtures/academy-outcomes.json). These outcomes describe this 2D model and these frozen inputs.

```powershell
npm.cmd run --silent academy -- measure
```

## Comparison and replay

The first change, `608346a`, fixed an incorrect same-conditions label for different core engines. The regression fixture keeps the measurements, mission and robot identical and changes the physics header from v3 to v2. The browser identifies incompatible versions and exports both original headers. A second browser case records two actual missions through campaign storage and shows their different scenarios and budgets. Unit coverage also changes the mission engine, evidence format and evidence version. An unsupported file format is rejected on import. Recognized historical core measurements remain inspectable. Personal records require matching current engine, rules, scenario, budgets and eligible execution conditions.

The existing curved Supply Run and Power Outage fixtures still exercise the corrected engine-v3 integration. Same-runtime CLI replay checks the recorded measurements and discrete events exactly. For cross-runtime replay, the explicit `--allow-roundoff` flag accepts at most `1e-7` on continuous fields with matching discrete evidence. Full genetic regeneration compares every selected weight strictly. Reading a Garage collection or an exported investigation never regenerates a population or awards a local milestone. [Replay contract and original engine investigation](MISSION_DIAGNOSTICS.md)

## Native Windows

Windows x64 10.0.19045, PowerShell 7.6.10, Node v26.7.0, V8 14.6.202.34-node.28, npm 11.4.1 and Playwright 1.65.1. Each command runs from the checkout.

```powershell
npm.cmd run verify:install
npm.cmd run verify:headless
npm.cmd run verify:browser
```

The frozen install added 187 packages and preserved lockfile SHA-256 `f64126c2dcc1f0aed28bff10d922fe63e6864583c89056939b84ba0a37ff5c77`. Headless passed 297 tests in 27 files, type checking, the production build and CLI checks. Eight campaign fixtures replayed exactly. The repeated benchmark hash was `eec97a4fd6596fd36975dac6e0857a00696681c312c1cb76ca9bd09267860fc7`. The training CLI measured a best initial fitness of 149.562267 and a selected fitness of 2,832.813113 in 107,254 ticks. Saved-weight replay, whole-run regeneration and the three-flight seeded mutation passed their distinct same-runtime checks.

All 40 production Chromium journeys passed in 2.1 minutes with one worker at `http://127.0.0.1:60167/navgenome/`. The training journey saved a named champion, flew that serialized controller, downloaded the personal collection, and used the real CLI to compare its replayed events with the flight. Regenerating the browser training population in Node selected the same winners and work counts. Three initial weights differed by up to 1.11e-16 and four final weights by up to 5.55e-17. The strict regeneration command returned mismatch and exit 1 even with roundoff enabled. Replaying the serialized controller passed.

The gates removed their temporary outputs. The final Windows directories `navgenome-browser-QsqwyY` and `navgenome-headless-ZQmxQc` were confirmed absent. Inspected early failed browser outputs were removed separately. The three committed production screenshots are intentional fixtures.

## Storage and recovery

The personal IndexedDB collection caps encoded data at 3 MiB. It supports 12 robot cards, 12 physical revisions per card, six named controllers, 40 pinned flights, 20 investigations and 12 distinct referenced training artifacts. The maximum-length Practice fixture took 148,979 bytes. Twenty-one such flights with tick bookmarks took 3,139,519 bytes. The twenty-second was refused with the earlier flights retained. Six names referencing the same measured 354-weight controller took 40,554 bytes together. The capacity test uses the serialized artifacts and multibyte names. [Limits, identity, export and recovery](PERSONAL_GARAGE.md)

Production acceptance exercises two tabs editing the same collection, a quota-aborted transaction and retry, damaged IndexedDB, conflicting imports with remapped references, and Web Locks for the blueprint shelf. It also covers individual Academy investigation import, a fresh browser profile importing a collection, explicit replay cancellation, zero idle frame scheduling and reopening a diagnostic bookmark. Stored original measurements remain independent of recomputed results.

## Defects found during acceptance

Entering the collection hid the test yard. A zero-size canvas could produce a negative drawing radius. The viewport now retains its last usable size and the camera bounds its padding. A second production journey caught a race between editing a robot name, changing its finish and saving. Component changes and saves now validate the name currently being edited. The archived flight still retains the earlier name, finish and physical revision.

Two acceptance fixtures also needed correction. A handwritten campaign export used a different assignment order than the real storage writer. The test now records both flights through `CampaignSession`. Chromium exposed the saved-flight selector as a combobox named “Pinned flight.” The narrow keyboard journey selects that accessible control and verifies the actual saved option. The outcome, numerical allowances and storage assertions stayed intact.

## Production screenshots

The Garage screenshots show a saved two-revision robot in a collection containing two controllers. The Academy screenshot shows the real trajectory when the evacuation beacon remained unfinished on the published field.

[Desktop Garage, 1440 × 1000](images/personal-garage-desktop.png) · [Narrow Garage, 390 × 844](images/personal-garage-narrow.png) · [Desktop Academy, 1440 × 1000](images/academy-floodplain.png)

## Linux

Docker ran the frozen installation, TypeScript production build, all 297 tests, headless CLIs and all 40 production browser journeys on Debian 12.15 linux/amd64 with Node 24.21.0 and Linux-native Chromium 159.0.8154.6. The Linux browser gate took 2.1 minutes with one worker. An independent run against the read-only release image as UID 1000 passed all 40 journeys in 123.1 seconds with zero skips, flaky results or runner errors. The release served the application, Academy chunk and all three JavaScript module workers on loopback under `/navgenome/`. [Exact Docker commands, release-server journeys and cleanup inventory](PHASE4_LINUX.md)

## Platform and remote boundaries

The headless gate verifies locked Darwin x64 and arm64 dependencies for both esbuild versions and Rollup. Native macOS execution was not run.

Repository-scoped reads showed private visibility, Actions disabled, Pages inactive, zero repository webhooks, and zero workflow runs, check runs, check suites or deployments on the remote baseline. The repository installation endpoint returned HTTP 401 with the existing credential. The private integrations page returned a signed-out 404 in the available browser session. These sources could not establish all third-party push subscriptions. At the close of that verification session, Phase 4 was committed locally and remote `main` was observed at `ce9a303`. On 2026-11-24, a new read of remote `main` confirmed the Phase 4 delivery at `64db180`. [Subsequent workshop verification](FLUENCY_VALIDATION.md)
