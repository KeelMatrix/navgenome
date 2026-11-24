# Workshop usability and verification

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
