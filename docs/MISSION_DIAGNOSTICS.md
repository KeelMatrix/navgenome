# Inspect a mission tick

Choose a completed candidate or evaluation case in mission training. The tick inspector reruns the frozen case. A campaign flight also has **Inspect flight ticks** in its debrief. Select a finding or use the tick slider and arrow keys. The map shows the robot **after** the selected fixed tick. The sensor table gives the origin, normalized inputs and ray distances **before** that tick's action. Wheel commands are the actual controller return values passed to physics. Post-step movement, charge, contact count, dwell and events come from the same simulation step.

Only this selected replay captures detailed observations. At most 1,900 ticks and 15 rays per tick fit the registered mission limits. The inspector scrubs an in-memory trace without a recurring playback timer. **Download diagnostic trace** saves that recomputed trajectory. **Compare trace file** compares another runtime's trace against it. A difference shows its first tick, processing phase, field and both values. Jump to that tick to inspect the surroundings.

## What a finding means

| Finding | Observable rule |
| --- | --- |
| Contact | First tick whose cumulative contact count increased. The map shows the robot position on the blocked tick. |
| Turning reversals | Three reversals within 30 ticks, using yaw samples of magnitude ≥0.5 rad/s. |
| Inspection reset | Positive dwell fell to zero while the same objective remained active. Position and speed distinguish leaving the region, exceeding the speed limit, or both. |
| Unfinished objective | Objective still active when the episode ended in failure. |
| Battery exhaustion | Episode ended with a depleted battery before the next objective completed. |
| Training success followed by evaluation failure | The selected genome completed a training case and failed this evaluation case. |

These findings summarize measurements. Establishing a design cause requires a controlled comparison. Wheel commands can steer left and right for a productive maneuver as well as during a stall.

## The curved replay discrepancy

The source recorded in the fixture is available at `a396b0fa9405c53f88227dd5d9706189d74d3944` in this history. The original `navgenome-fixed-step-v2` code ran in Node 26.7.0 (V8 14.6.202.34-node.28) and Chromium headless shell 159.0.8154.6 (V8 15.9.128.1, Playwright 1.65.1) on Windows 10 build 19045 x64. Both runtimes loaded an identical JavaScript bundle with the real controllers and complete mission runner. The measurement tool reads wheel outputs as applied by physics. Both tested reactive policies already emit normalized commands.

| Engine and case | First sample difference | First difference above `1e-7` | Maximum continuous terminal difference | Maximum continuous tick-field difference |
| --- | --- | --- | ---: | ---: |
| v2 Supply Run, Pocket Navigator | Post-step linear speed, tick 5 | Post-step linear speed, tick 104 | 2.0153760033281287e-5 | 6.305107653190589e-4 |
| v2 Power Outage, extended Longhaul Rover | Post-step linear speed, tick 524 | Post-step linear speed, tick 802 | 3.153524460230983e-6 | 6.252527136609842e-4 |
| v3 Supply Run, same mission and design | Pre-action goal bearing, tick 40 | None | 0 | 6.394884621840902e-14 |
| v3 Power Outage, same mission and design | Post-step linear speed, tick 558 | None | 0 | 4.263256414560601e-14 |

On Supply Run tick 104 the two engines measured 63.999990126955616 and 63.99999025523779 units/s. Yaw was −2.1891e-6 rad/s. On Power Outage tick 802 they measured 43.99995832278918 and 43.999958484483265 units/s. Yaw was 5.4150e-6 rad/s. In both cases the old circular-arc integrator subtracted almost equal trigonometric values, then divided by the tiny angular velocity. A small runtime rounding difference was amplified into a difference large enough to change a later observation. Both missions still produced the same ordered objective events and terminal status.

Engine v3 introduced a calculation that evaluates the same differential-drive arc using its midpoint heading. With substep duration `dt`, half-turn `h = angularVelocity × dt / 2`, and forward speed `v`, the signed chord is `v × dt × sin(h) / h`, with a continuous limit of `v × dt` at zero turn. Projecting the chord along `heading + h` avoids subtracting nearly equal sine or cosine values. Geometry, fixed timestep, collision substeps, energy charging, and the `1e-7` limit remain as in the reviewed experiment. The original Windows reports, event ticks and aligned first-divergence samples are retained in the [v2 regression fixture](fixtures/curved-replay-v2.json).

## Supported replay contract

An **exact terminal result** requires the same compatible frozen deployment, objective events and ticks, discrete counters, termination, score, and every terminal measurement. **Within-roundoff** requires exact discrete agreement and an absolute difference ≤`1e-7` in every compared continuous field. Any discrete difference or larger continuous difference produces **mismatch**. A different recorded physics engine or deployment gives **incompatible**. Engine v4 uses clockwise-positive yaw and physical left and right wheel labels. The v2 fixture remains available for diagnosing the original discrepancy. Regenerate v3 evidence under v4 before using it for current comparisons.

A **trace comparison** adds the per-tick input observation, command, post-step state and objective changes. It returns the earliest difference, the earliest difference outside the allowance, and the maximum continuous difference. The CLI reports the terminal and trajectory results independently. In these v3 Windows runs the terminal results were exact and the traces were within-roundoff. Within-runtime replay of the unchanged frozen inputs and code is exact. The measurements above establish no universal cross-runtime upper bound on future controllers or cases.

Use a new output file for each capture. Browser exports include the browser-reported user agent and platform. The browser UI cannot read its JavaScript engine build. Node records its Node and V8 versions. The measurement harness gets Chromium's build and JavaScript version from the local test browser.

```powershell
npm.cmd run mission -- run supply-run --out results/supply-attempt.json
npm.cmd run mission:trace -- capture results/supply-attempt.json --out results/supply-node-trace.json
npm.cmd run mission:trace -- compare results/supply-node-trace.json
npm.cmd run mission:trace -- compare downloaded-browser-trace.json --allow-roundoff
npm.cmd run verify:browser -- browser/curved-replay.spec.ts
```

Capture reports its comparison with the input attempt and writes the newly measured trace. Compare reruns the trace's embedded report. Each command writes structured results to stdout and input errors to stderr. Exact passes by default. `--allow-roundoff` additionally accepts within-roundoff. Mismatch and incompatibility return an unsuccessful exit status.

To reproduce the original and corrected numerical experiments, run the following from the integrated checkout. The archive commands extract the reference source into a separate directory. The measurement tool only reads it. Use a new task-owned directory for a repeat. The measurement command prints both runtime identities, first divergent fields, terminal classification and maximum differences for both curved assignments.

```powershell
New-Item -ItemType Directory -Path .local/curved-reference
git archive --format=zip --output=.local/curved-reference/reviewed.zip a396b0fa9405c53f88227dd5d9706189d74d3944 -- src
Expand-Archive -LiteralPath .local/curved-reference/reviewed.zip -DestinationPath .local/curved-reference/reviewed
node --import tsx scripts/measure-curved-replay.mjs --source .local/curved-reference/reviewed
node --import tsx scripts/measure-curved-replay.mjs
```
