# Workshop usability and verification

> Historical verification record. Screenshots, navigation, dependencies and results reflect the revision tested. See the [current reproduction steps](../CONTRIBUTING.md#local-verification).

On 2026-11-24 the local and remote `main` branches both started at `64db180b7609db4b3573ba37ee5075ed3c20fc0b`, with a clean checkout. This cycle used the existing assignments, Academy activities, controller rules, fixed-step engine and personal Garage database.

## Walkthrough before the changes

I opened the untouched production build under `/navgenome/` in an empty Chromium context, at 1280 × 800. I navigated from the visible controls and read the outcomes before using scripted acceptance tests.

- The Garage offered six workspace buttons. Above the robot I found **Go to test yard**, **Train this robot**, **Choose rescue mission**, **Open personal collection** and **Start first lesson**. The prominent mission button and the first-lesson button led to different starting points.
- I chose the first lesson. The workbench had shown Pocket Navigator. The field now showed Gate Scout, and **Run experiment** started at y=1127, below the viewport. From activating Run to finding an available save control took 862 ms, including browser interaction overhead. The robot simulated 5.55 seconds in 333 ticks. I could read the result more easily than watch the approach to the gate.
- The debrief showed 1/1 objectives, tick 333, 10.073 energy units, zero contacts and two wheel outputs. I changed the chassis to standard to see whether its 26-unit body would fit the 24-unit opening. The clearance check stopped that setup. The completed compact result and its save button also disappeared. I had to refly the compact robot to keep the earlier result.
- After an acknowledged save and reload, the Garage showed one robot, one pinned run and the next lesson. The workbench still showed Pocket Navigator. To watch the saved Gate Scout run I opened **Personal collection → Milestones → Open investigation → Inspect flight 1 → Verify and inspect replay**. Verification immediately brought up the tick inspector. To continue, I returned to Garage and selected **Continue Academy**.

These are observations from one task-based walkthrough. They identify specific obstacles and actions. They do not measure how frequently independent players return.

## Walkthrough after the changes

On a fresh Garage screen I could see **Try the gate**, the name Gate Scout and the 24-unit objective together. **Research tools** housed the training and research workspaces. I entered the Academy from the first card, checked the 18-unit body and watched the balanced motor drive through the opening. At normal speed I could follow the approach, passage and stop at the crew. Pause, speed and the target stayed above the moving robot.

The debrief named the reached target, elapsed time, energy and contact count. I selected the eco motor as my next experiment and visited Garage. **Return to measured result** reopened the balanced run with eco still selected for the next run. **Save and run** kept the first robot and its measurements before starting the eco robot. The comparison showed the changed motor, equivalent scenario/controller/budget and a 2.53-second longer run using 1.365 more energy units. **Save and continue** opened the scanner lesson.

After reloading, Garage showed Gate Scout’s selected revision, the recent comparison, a pinned run and the next lesson. **Reopen saved comparison → Watch replay** went directly from the Garage to observing the saved robot. I could pause at an individual tick and return to the lesson. **Check result** opened a separate recomputation. An early narrow-screen acceptance run caught the browser restoring a scrolled Academy position over the new Garage after reload. Startup now leaves scroll restoration to the workspace and its focus targets.

| Gate Scout on the same Narrow Passage | Reached crew | Fixed ticks | Seconds | Energy used | Contact steps |
| --- | --- | ---: | ---: | ---: | ---: |
| Balanced motor | Yes | 333 | 5.55 | 10.073 | 0 |
| Eco motor | Yes | 485 | 8.08 | 11.438 | 0 |
| Sprint motor | Yes | 243 | 4.05 | 9.295 | 0 |

All three used the same compact chassis, built-in reactive driver and task. On this route the sprint motor reached the crew soonest and spent the least total energy. The inspection activity measures a different tradeoff. Its faster robot must slow down to complete each hold.

At 1280 × 800 the ready Run control was at y=497 and the finished **Review result** link at y=446. At 390 × 844 these were y=524 and y=474. The returning comparison action was at y=310 and y=377 respectively. Both profiles showed zero page-wide horizontal overflow and zero page errors. Including browser input, screenshot and completion-detection overhead, the 1× balanced run took 5.908 seconds on the laptop viewport and 5.834 seconds on the narrow viewport.

### Playback and evidence

The visual clock grants consecutive fixed simulation steps from elapsed time. It caps each frame’s wall-time contribution at 100 ms. Returning after a long gap therefore delays visual completion without jumping over physics. Hiding the tab or leaving pauses the experiment. Resuming starts with a new time anchor. The final state is published once, including between the reference and the modified robot. Watch defaults to 1×, with 4× and 8× available. The accelerated result checker has its own job. Neither an observation nor a result check grants local progress.

| Simulated display refresh | 333rd tick painted at 1× | At 8× |
| ---: | ---: | ---: |
| 30 Hz | 5.5667 s | 0.7000 s |
| 60 Hz | 5.5500 s | 0.7000 s |
| 144 Hz | 5.5556 s | 0.6944 s |

Each cell ends with the same 333 physics steps. The timing tests also cover slow-frame catch-up, visibility loss, fractional timing, disposal and zero pending frames after completion. The Academy tests cover transitions between cases, immutable measured setups, deliberate replacement, delayed writes, quota failure, retry and explicit discard. The tab keeps one current job and one completed result in memory. Save or export before closing the tab. The existing 3 MiB personal library and its transactional recovery continue to own durable comparisons. [Storage limits and recovery](PERSONAL_GARAGE.md)

### Production screens

These are viewport captures from empty local Chromium profiles served at `/navgenome/`. The result views follow **Review result**. Returning views follow a committed save and reload.

| Production state | Laptop · 1280 × 800 | Narrow · 390 × 844 |
| --- | --- | --- |
| First visit | [Garage](images/loop-first-laptop.png) | [Garage](images/loop-first-narrow.png) |
| Approaching the gate at 1× | [Active run](images/loop-active-laptop.png) | [Active run](images/loop-active-narrow.png) |
| Crew reached, work unsaved | [Debrief](images/loop-result-laptop.png) | [Debrief](images/loop-result-narrow.png) |
| Returning to saved work | [Continue your work](images/loop-return-laptop.png) | [Continue your work](images/loop-return-narrow.png) |

## Windows verification

Windows 10 build 19045 x64 used Node 26.7.0, V8 14.6.202.34-node.28, npm 11.4.1 and Chromium 159.0.8154.6. The completed integration and browser acceptance source is `5469d40d1af3611a75ceac2abecd05bb94c58a30`. The headless gate started before the final browser-only delayed-write test commit. Simulation and unit-test sources were identical.

| Standalone PowerShell command, from the checkout | Observed result |
| --- | --- |
| `npm.cmd run verify:install` | Installed 187 packages. Frozen SHA-256 `f64126c2dcc1f0aed28bff10d922fe63e6864583c89056939b84ba0a37ff5c77` matched before and after. |
| `npm.cmd run verify:headless` | 315 tests across 30 files passed. TypeScript and the production build passed. All eight mission fixtures replayed exactly and repeated with identical report bytes. The benchmark report SHA-256 was `eec97a4fd6596fd36975dac6e0857a00696681c312c1cb76ca9bd09267860fc7`. |
| `npm.cmd run verify:browser` | 43/43 production journeys passed in 2.8 minutes with one Chromium worker under `/navgenome/`. This included Academy, saved work and recovery, keyboard and narrow layouts, campaign replay, module workers, Evolution, training, Transfer and benchmark evidence. |

Headless verification included battery exhaustion, the research benchmark and Transfer, replay of a serialized champion, independent regeneration of the full genetic experiment and the seeded Academy mutation. Same-runtime mission training measured 149.56226685952032 to 2832.81311297446 over 107,254 fixed ticks. The existing tests retain the historical-engine incompatibility classification and the engine-v3 curved-path fixtures. Continuous roundoff acceptance remains opt-in for the CLI at the existing bound. The headless gate checked the locked Darwin x64 and arm64 dependencies. Native macOS execution was not run.

The browser’s saved 243-tick sprint run replayed exactly through the real Academy CLI. Separately, full training regeneration from the Windows Chromium export in Node reported a strict mismatch. The initial winner differed in three weights (maximum `1.1102230246251565e-16`) and the champion in four (maximum `5.551115123125783e-17`). Selected IDs still matched. The tests check for honest classification and CLI exit behavior on these different operations.

The frozen install and checks used the existing npm and Playwright entry points. The final Windows browser output directory was removed by the verifier. The two task-owned preview builds and their capture helper were removed after screenshots were checked. The failed intermediate narrow-reload test’s own output was inspected and removed.

## Linux verification

Docker ran the frozen source at `5469d40` with native Linux Chromium. Frozen install preserved its lockfile. All 315 tests, the production build, headless CLI checks and 43/43 browser journeys passed. A second 43/43 run exercised the read-only UID 1000 release under `/navgenome/`. Replaying serialized champion weights reproduced the recorded evaluation failure within roundoff. Full genetic regeneration reported its strict genome mismatch and exited 1. Cleanup removed all four verified task containers, four unused tagged images and the temporary source/result copies. [Commands, per-case drift, runtime and cleanup inventory](FLUENCY_LINUX.md)

## Remote status on 2026-11-24

`git ls-remote --heads origin main` returned `64db180b7609db4b3573ba37ee5075ed3c20fc0b`. The repository API showed private visibility, Actions disabled, Pages inactive, zero repository webhooks, zero workflows and zero check suites on that commit. The repository installation API returned HTTP 401 with the existing credential. The private installed-apps page returned GitHub’s signed-out 404 in the available browser. Third-party push subscriptions therefore remain unverified. The new commits were retained on local `main` under the push condition for this cycle.
