# Mission training validation

> Historical verification record. Screenshots, navigation, dependencies and results reflect the revision tested. See the [current reproduction steps](../CONTRIBUTING.md#local-verification).

Measured on 2026-11-24. The checkout started clean on local `main` at the reviewed campaign revision `5a8f6bf1dcbce89f52d1f1df81fba2bfe7707d26`. The final application and test revision was `01bba3fcf3f052f980e2b647cc78fc9587ddcccb`. Later commits record documentation. [How to run the experiment](MISSION_TRAINING.md)

## Measured controllers

Both runs used Pocket Navigator, a 13 → 4 → 2 network, 8 candidates and 5 generations. Training field seeds were 42 and 2581720956. The independent evaluation generator used seed 271828, and the policy seed was 0. Maximum work was 85 episodes and 110,500 fixed ticks. Every generation evaluated 16 episodes. Both reactive reference flights succeeded in 487 and 515 ticks with zero contacts.

| Genetic seed | Best of initial population | Selected by training | Training missions solved, initial → final | Separate evaluation | Total work |
| ---: | --- | --- | --- | --- | ---: |
| 42 | g1-r4, 586.309825 | g5-r7, 5036.793712 | 0/2 → 2/2 | 3/3 | 102,493 ticks |
| 1 | g1-r5, 149.562267 | g3-r4, 2832.813113 | 0/2 → 1/2 | 1/3 | 107,254 ticks |

Seed 1 kept g1-r5 after the second generation tied. Generation three selected g3-r4. The last two generations tied its fitness, so the earlier champion remained selected. [Exact genetic settings, suite IDs, generation winners, scores and case measurements for both seeds](fixtures/mission-training-examples.json)

| Seed-1 evaluation field | Objective events | Terminal tick | Energy used, EU | Contact steps |
| --- | --- | ---: | ---: | ---: |
| 3112453819 | Radio at 838, evacuation beacon and completion at 1101 | 1101 | 34.514 | 0 |
| 1450100491 | Radio at 832, evacuation beacon unfinished at the step limit | 1300 | 40.307 | 0 |
| 2651501026 | Radio at 601, evacuation beacon unfinished at the step limit | 1300 | 40.150 | 29 |

The seed-1 example contains the selected genome, original robot and complete frozen suites. Its 18,166-byte file has SHA-256 `f89e13d50281e7480cd0902f507bb4851cdee791a70da281e7937d3b1d515de8`. Independent CLI selection verification reproduced its history and cases exactly in the recording runtime. The production browser journey also runs this configuration live, starting from the entire untrained population. [Portable recorded controller](../public/examples/floodplain-training.json)

## Windows verification

Windows x64 10.0.19045, PowerShell 7.6.10, Node 26.7.0, V8 14.6.202.34-node.28, npm 11.4.1, Playwright 1.65.1, Chromium headless shell 159.0.8154.6 (V8 15.9.128.1). The scripts built the production site, used temporary task-owned outputs and allocated an available loopback port under `/navgenome/`. The final browser gate used one worker at `http://127.0.0.1:55573/navgenome/`.

```powershell
npm.cmd run verify:install
npm.cmd run verify:headless
npm.cmd run verify:browser
```

- The clean install used 187 packages and preserved lockfile SHA-256 `f64126c2dcc1f0aed28bff10d922fe63e6864583c89056939b84ba0a37ff5c77`. The dependency manifest and lockfile are identical across the integration and final test runs.
- All 270 tests in 24 files passed. Headless checks include TypeScript and a production build, deterministic benchmark exports, three battery-exhausted policies, eight real mission CLI cases with exact reruns, two curved trace captures, and a full training selection verification and deployment. The repeated benchmark report SHA-256 was `eec97a4fd6596fd36975dac6e0857a00696681c312c1cb76ca9bd09267860fc7`.
- All 29 production browser journeys passed in 1.6 minutes. Coverage includes Garage, campaign, Evolution, Transfer and notebook flows, plus training from preflight to deploy at 390 px width, keyboard input, recorded example rerun, export/import/CLI replay, workspace pause, stopping inside a generation, zero idle scheduling, stale response rejection, quota recovery across a new robot handoff, and real worker error recovery. Completed candidate inspection and imported evidence leave campaign progression untouched.

The first broad headless run found two historical Transfer expectations from engine v2. Re-execution on v3 produced new exact fitness and energy measurements on the same saved controller, scenarios and budgets. The regression pins these measured v3 values, and the guide preserves the original v2 results. [Transfer measurements](TRANSFER_LAB.md)

## Numerical findings

The original curved Supply Run and Power Outage discrepancies reproduced on the reviewed source in Node and Chromium. The per-tick trace localized them to arc integration near zero yaw. The midpoint/chord implementation in engine v3 gives exact terminal outcomes on those two measured cases. Their Windows trajectories still differ by up to 6.39e-14 and 4.26e-14 respectively. Both remain within the existing 1e-7 continuous limit. Discrete objective events, terminal reason and counters require exact agreement. [Original fixtures, runtime versions, first divergent ticks and reproduction commands](MISSION_DIAGNOSTICS.md)

Full **training regeneration** and **frozen controller replay** answer different questions. Regenerating the browser's seed-1 population in Windows Node selected the same candidate IDs across all five generations and reproduced all 40 candidates, 85 episodes and 107,254 ticks. Three initial weights differed by at most 1.11e-16 and four champion weights by at most 5.55e-17. Gaussian sampling uses the runtime's transcendental functions. The largest compared continuous selection statistic differed by 5.06e-12. Full verification correctly returned `mismatch` and exit 1, including with `--allow-roundoff`, because controller identity requires the same weights. The CLI reports per-genome differences. Replaying the **serialized** browser weights on the first failed evaluation field reproduced the radio at tick 832 and the same timeout. The maximum terminal drift was 2.63e-11, classified `within-roundoff`. Same-runtime checks continue to require exact results.

## Portability, cleanup and remote state

Linux ran the same install, headless and production browser gates with native Chromium, including the read-only production server running as UID 1000. Per-run commands, runtime versions, resource caps, release asset checks and cleanup are recorded separately. [Linux container verification](TRAINING_LINUX.md)

Static macOS checks validated the locked Darwin arm64 and x64 native dependencies for the bundler and both esbuild installations. Native macOS execution was not run.

Successful Windows gates removed their own temporary output. After measuring the failed cross-runtime regeneration probe, its inspected 20-entry temporary tree was removed. The historical numerical experiment also removed its task-owned source and output. Local source changes include the measured fixtures and portable example used by the gates.

Read-only repository checks found GitHub Actions disabled, no registered repository webhooks, no Pages site, no tracked workflows and no check runs or deployments on the reviewed remote push. The installation endpoint requires an app-authenticated token and the browser session could not open the private repository settings. These repository-scoped checks could not establish whether an installed third-party app would start a push-triggered job. The commits stayed on local `main`.
