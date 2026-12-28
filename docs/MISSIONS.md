# Rescue missions

From Garage, open **Missions → First Response → Use recommended design → Deploy autonomously**. The field shows the robot, its trail and its scanner rays. Pocket Navigator follows the advertised beacon bearing until its center enters the marked circle. On the original workshop course, all three reactive starters missed their target. [Workshop measurements](VALIDATION.md#garage-and-academy)

## The six assignments

| Assignment | What completes the mission | Recommended design with reactive control |
| --- | --- | --- |
| First Response | Enter the rescue beacon. | Pocket Navigator crosses the open field on its standard battery. |
| Survey Sweep | Inspect the bridge, clinic and shelter in order. Stay inside each ring at ≤45 units/s for 30 consecutive ticks. Exiting the ring or exceeding the speed limit resets the current scan. | Longhaul Rover’s eco motor supports a slow inspection pass. |
| Supply Run | Pick up the medical kit at the depot, then enter the field hospital with the kit. | Pocket Navigator has the turning range and battery capacity for both legs. |
| Narrow Passage | Reach the crew through a 24-unit opening. | Gate Scout is Pocket Navigator with five scanner rays. Its 18-unit disk fits. The 26- and 34-unit bodies fail geometric preflight. |
| Unfamiliar Territory | Reach the radio and then the evacuation beacon on a seeded floodplain. | Pocket Navigator, reference seed 42. **New variation** changes the seed, debris and posts. |
| Power Outage | Activate a relay and return to the charging bay on at most 27 EU. | Longhaul Rover limits draw on the return leg. The light battery starts with just 18 EU. |

Choose **Use recommended design** to load the assignment’s complete blueprint and reactive controller. **Mission robot** can select any starter. **Revise in Garage** opens the parts editor and saved blueprints. When you return, check the geometry, charge and time limit in the **Ready check**. A design change keeps the mission geometry fixed.

Every flight has one disk robot and one continuous controller. A fixed tick advances the wheels, charges energy and checks the active objective. Only one stage can complete per tick. Finishing the last stage takes priority over battery depletion, which takes priority over the step limit. The next stage inherits position, heading, wheel state, controller memory and remaining charge. The cargo slot holds one package, clears on delivery and has no modeled mass or energy effect.

The reactive policy sees scanner distances, the current target and velocities. The field markers, future objectives and clearance calculation are observer information. A compatible Lab champion can fly with the robot and scanner on which it was trained. A physical configuration or input-dimension mismatch blocks deployment. Campaign missions do not train the controller.

## Read a flight and revise it

The numbered tracker follows the world markers. An unbroken ring marks the current target, a dashed ring marks a waiting target, and a check marks a finished objective. During a survey the tracker shows dwell ticks. During a delivery it shows kit ownership.

The debrief records the terminal reason, objectives still open, simulated seconds, energy and contact steps. A contact step counts one tick with blocked translation. To see a battery tradeoff, run Power Outage twice with Longhaul Rover, changing only its battery. Both versions reach the relay on tick 507. The light pack runs dry at tick 810. The extended pack returns at tick 1,031 with 4.02 EU remaining.

**Retry same scenario** starts a new deployment using the current design. The original evidence remains in the retained attempts. In **Compare attempts**, choose A and B to see both sets of components, resource use, progress and points. **Replay A/B** watches the original inputs. **Retry A/B** starts a new attempt with that entry’s frozen configuration. Different controllers, policy seeds, mission geometry, budgets, execution modes or manual commands are flagged.

**Practice** accepts WASD or arrow keys while the field has focus. It records one wheel pair per fixed tick and earns no campaign points. Pausing, hiding the tab or losing window focus stops flight scheduling. Resume is explicit. Cancellation and workspace departure keep partial measurements with their own statuses. A tab interrupted before it saved measurements can report only that a deployment started.

## Progress, evidence and replay

This browser origin retains the selected design, assignment, variation, four recent attempts, two chosen comparison entries and the best earned completion per assignment. Overlapping entries share a report. The archive holds at most 12 reports and 4 MiB. Progress saves use a cross-tab lock and check the previously read value before writing. When persistence fails or another tab has updated the saved campaign, the workspace explains how to export the in-memory result.

**Download attempt** exports an independent, versioned JSON report. **Open attempt report** validates the file and keeps its recorded outcome separate from a new replay. **Export campaign** saves the retained collection. **Open campaign export** lets you inspect its reports, replay one, or retry its design to earn local progress. Opening evidence does not award credit.

The common browser/CLI runner freezes the blueprint, derived physical configuration, controller and policy seed, objective order and rules, full geometry, version and work budgets. Generated floodplains get at most four candidates before an authored fallback. Preflight checks every objective region and connecting leg with the selected body radius. Only a measured run establishes controller success and battery sufficiency.

Reports allow at most 512 KiB. The six registered assignments bound replay to 1,900 fixed ticks per attempt. Practice requires exactly one wheel pair per executed tick. The parser reconstructs the recognized plan, validates dependencies, geometry and measurements, and recomputes the score. Replay checks individual event kinds, IDs, ticks, ordering and termination. Numeric discrepancies are reported separately from discrete differences. The existing absolute allowance of `1e-7` applies only to continuous measurements. CLI acceptance of roundoff requires an explicit flag.

The CLI uses the recommended blueprint by default. Each output path must be new. Run these standalone commands from the checkout after installing dependencies.

```powershell
npm.cmd run mission -- run first-response --out results/first-response.json
npm.cmd run mission -- replay results/first-response.json
npm.cmd run mission -- run unfamiliar-territory --seed 0 --out results/floodplain-zero.json
npm.cmd run mission -- run power-outage --design panorama-scout --out results/scout-outage.json
npm.cmd run mission -- replay results/scout-outage.json
npm.cmd run mission -- run supply-run --blueprint my-garage-blueprint.json --out results/my-supply-run.json
npm.cmd run mission -- replay downloaded-attempt.json --allow-roundoff
```

Campaign scoring lives in `summarizeMission`. A failed autonomous run earns the floor of 800 times the completed fraction. Success earns 1,000 plus the rounded sum of 200 times the remaining charge fraction, 100 times the unused time fraction and 50 divided by one plus contact steps. Manual, cancelled and interrupted attempts have no score. Evolution and Transfer continue to use navigation fitness.

To evolve a controller on the selected assignment and design, choose **Train on this mission**. **Use champion in Missions** restores its exact hardware and mission to the ready check. Deploying starts a new campaign run. After it finishes, **Save robot and run** keeps the pair in your personal Garage. Viewing imported results and inspecting a training case earn no campaign credit. [Mission training](MISSION_TRAINING.md)

These scenarios test the simulated designs under the stated budgets. Fresh variations can share geometry or resemble previously experienced courses. They provide no held-out provenance or evidence of physical rescue capability. [Measured campaign outcomes](VALIDATION.md#rescue-missions)

For a flight you want to revisit, choose **Save robot and flight** in its debrief. **Garage → Open personal collection → Pinned flights** keeps the frozen deployment and links its hardware revision. Select another flight to review parts, actual physical parameters, scenario, budgets, controller and engine versions. Historical physics remains visible in the comparison and its export. [Personal Garage guide](PERSONAL_GARAGE.md)
