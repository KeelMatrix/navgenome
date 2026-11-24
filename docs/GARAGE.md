# Build and test a robot

The Garage opens with Pocket Navigator on a first visit and restores the selected personal robot on return. The body outline shows its circular collision footprint. Its scanner casts an evenly spaced fan from the center. The workbench magnifies the robot so you can see the components. The test yard displays the actual sensing distances and collision geometry.

**Save robot** retains the current parts as a hardware revision. **Open personal collection** links revisions, trained controllers, pinned runs and saved Academy comparisons. On return, **Continue your work** opens a saved robot, pinned run or latest comparison directly. **Blueprint files and shelf** holds the optional parts-only tools. [Personal Garage records, limits and recovery](PERSONAL_GARAGE.md)

The **Choose rescue mission** button takes your current draft to the mission ready check. **First Response** is a short autonomous beacon rescue for Pocket Navigator. **Revise in Garage** returns to the same draft and preserves the mission scenario for a hardware comparison. Returning to Missions after a page reload restores the campaign selection and its last selected robot. [Campaign guide](MISSIONS.md)

## Drive in the test yard

**Try the gate** opens the Academy’s autonomous 24-unit clearance experiment. For hands-on driving, choose **Go to test yard** and start **Manual drive**. Focus the yard and hold the up arrow or W to drive forward. Left and right arrows turn. Release the keys to stop the wheels. The test yard’s first gate is 30 units wide. Pocket Navigator is 18 units across and Panorama Scout is 26. Longhaul Rover is 34 units across and must go around. The outside lane remains available to each starter.

The goal is the green target. Use the range overlay to see nearby obstacles and watch the contact-step counter when a wheel command pushes against a wall. **Reactive drive** uses the same scanner and goal observations. It can stall or choose a poor route. A geometrically reachable target still requires a controller that can find it.

Each start freezes the robot and test yard. Edit a draft during a test, then start a new test to compare the change. Pausing freezes simulated time and energy. A workspace switch closes the yard test and preserves the Garage draft for this visit. Blur releases the drive keys. Returning focus never reapplies a held command.

## Component choices

| Part | Available settings | Modeled effect and build cost |
| --- | --- | --- |
| Chassis | Compact, standard, wide | Disk radii 9, 13, 17 units. Cost 8, 12, 16 credits. |
| Wheelbase | 14, 18, 24 units | Wheel-speed difference divided by wheelbase sets turning rate, capped by the motor. Cost is half the wheelbase. The axle must fit the disk diameter. |
| Motor | Eco, balanced, sprint | Wheel speed limits 55, 80, 110 units/s and angular limits 3, 5, 7 rad/s. Cost 8, 17, 27 credits. |
| Scanner | 5, 9, 15 rays · 90, 150, 210 units · 90°, 180°, 270°, 360° | Ray count changes the number of sampled directions and the neural input dimension. Cost is rays + range / 15 + degrees / 45. |
| Battery | Light, standard, extended | 18, 42, 80 energy units (EU). Cost 7, 15, 27 credits. A larger battery adds capacity and uses more budget. The model has no battery mass or inertia. |
| Finish | Amber, teal, indigo | Cosmetic. Zero credits. |

Total component budget is 100 credits. Invalid changes leave the last valid design open. A scanner with a full circle uses distinct directions around the circle. Narrower fans include their outer bearings. One ray in an imported Lab configuration points forward.

All workspaces use the same energy model. With normalized left and right wheel commands, each simulated second costs

```text
0.4 + 0.012 × rays × (range / 100) × (1 + fanRadians / (2π))
    + 0.02 × motorSpeedLimit × (abs(left) + abs(right)) / 2
```

Blocked wheels still draw their commanded effort. Energy bottoms out at zero. Within a fixed step, reaching the goal takes precedence over exhausting the battery, followed by the step limit. Training scores still come from the shared fitness function. A cancelled batch can contain finished episodes, each with its own outcome. Its unfinished work has no terminal result.

## Blueprint files and storage

A version 1 blueprint is a flat JSON object with the following fields. The Garage computes cost, robot dimensions, sensor configuration, and energy rates from the choices.

```json
{
  "format": "navgenome-blueprint",
  "version": 1,
  "id": "pocket-navigator",
  "name": "Pocket Navigator",
  "chassis": "compact",
  "wheelbase": 14,
  "motor": "balanced",
  "rays": 9,
  "range": 150,
  "fov": 180,
  "battery": "standard",
  "finish": "amber"
}
```

Names contain 1–48 printable characters. IDs use 1–64 lowercase letters, digits and hyphens, starting with a letter or digit. Chassis, motor, battery and finish use the lowercase option names in the table. Unknown fields and versions are rejected.

**Save blueprint** updates an existing identity or adds it to the collection. **Clone design** makes a draft with a new identity. Save it to keep both variations. **Open saved** reopens an entry. **Delete saved** asks for confirmation. The collection allows 12 entries and 8 KiB total serialized data per browser origin. Each imported file also has an 8 KiB limit. Changing browser, local port or site origin gives a separate collection. Clearing site data can remove the collection. **Export JSON** makes a portable copy. A blueprint contains no trained weights, active test, or population.

## Use a design in the Lab

**Use this design in Lab** previews the physical settings, scanner, battery, input count, and course. Check them before replacing an existing in-memory Evolution run. Cancelling keeps that run available. Applying checks clearance and prepares an untrained population. Start, pause, or step training in Evolution.

A controller file travels with the robot and sensor configuration used to train it. Importing a different robot's controller into an applied design is rejected. Transfer lab can open that controller with its own recorded configuration. Before training a champion, Transfer can run the reactive and random baselines on the applied robot. Loading the recorded generalist explicitly switches to its recorded robot.

Energy-aware controller, experiment and scientific evidence files carry new version identifiers. Older files remain untouched if rejected. Benchmark replay uses the full frozen plan, including battery capacity and recorded random-action seeds. Reports distinguish battery exhaustion, step exhaustion, and arrival and record energy consumed and remaining. An exact replay independently recomputes these fields. See the [Transfer guide](TRANSFER_LAB.md) and [engine reference](ENGINE.md).
