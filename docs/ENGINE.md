# Simulation and controller reference

NavGenome's simulation is plain TypeScript with no dependency on React, Canvas, the DOM, or wall-clock time. Browser training, champion playback, and headless experiments use the same `Simulation` class. A controller sees an observation and returns two wheel commands; it never receives world geometry or a mutable robot state.

## World and coordinate system

The built-in courses measure 960 by 600 world units. A world contains its dimensions, one starting pose, one circular destination region, rectangles and circles representing solid obstacles, and an ordered list of optional checkpoint regions. Coordinates are continuous. Positive x points right, positive y points down, and positive heading turns clockwise, matching Canvas coordinates.

Open Field, Slalom, Narrow Passages, and Maze use fixed, hand-designed geometry. The experiment seed adds up to five world units of starting-position variation on each axis and up to 0.1 radians of heading variation. Every candidate evaluated with the same course and seed starts under identical conditions. Changing only the seed measures robustness to starting-pose variation; it does not generate a new maze. Automated tests find a collision-free path through each course for a disk larger than the default robot.

## Differential-drive dynamics

Wheel commands are clamped to [-1, 1] and multiplied by the configured maximum wheel speed. The default robot has radius 9, wheelbase 20, maximum wheel speed 80 units per second, and maximum angular speed 5 radians per second.

The motion equations are:

```
v = (vLeft + vRight) / 2
omega = clamp((vLeft - vRight) / wheelbase, -maxAngularSpeed, maxAngularSpeed)
headingNext = heading + omega * dt
```

For a turn, the position follows the exact constant-velocity arc during the timestep. Straight motion uses the limiting linear equation. Reverse motion, rotation in place, and stopping all follow directly from the two wheel commands. In this coordinate convention a faster left wheel produces a clockwise turn. A faster right wheel turns counterclockwise. Engine v4 uses these physical wheel names throughout the simulation, manual controls and traces. The neural network emits the right wheel first and the left wheel second.

Physics advances at a fixed default timestep of 1/60 second. Increasing training speed executes more of these fixed steps; it does not increase the timestep. Each motion step is subdivided to limit travel to 0.4 robot radii per subdivision and heading change to 0.12 radians. Circle-versus-circle, circle-versus-rectangle, and world-boundary checks block colliding translation. Rotation remains possible while blocked, so a circular robot can turn away from a wall. A physics step with one or more blocked subdivisions adds one collision to the episode count.

Episodes stop when the center enters the goal, the battery empties, or the step budget expires, in that priority order. `stationarySteps` is the cumulative number of physics steps with less than 0.01 world units of movement. It is not an immobilization streak; a spinning robot accrues stationary steps. No separate immobilization timeout is implemented. This cumulative value supports the fitness function's idle-time penalty.

## Battery and episode results

Every robot has a finite battery measured in simulation energy units (EU). The default Lab robot starts with 100 EU. The model uses three rates per simulated second.

| Contributor | EU per simulated second |
| --- | --- |
| Idle electronics | 0.4 |
| Center scanner | 0.012 × rays × (range / 100) × (1 + field of view in radians / (2π)) |
| Motor effort | 0.02 × maximum wheel speed × average of the two absolute normalized wheel commands |

At full forward command the default robot uses 2.243 EU/s. The wheels draw the same commanded energy when blocked. A larger battery supplies more energy without changing speed, inertia, or the collision radius. Pausing advances zero simulation time and consumes zero energy.

Each fixed step executes its full motion, deducts the charge for that step down to a floor of zero, then resolves the endpoint. Reaching the goal takes priority over simultaneous depletion. An empty battery takes priority over simultaneous budget expiry. Spawning inside the goal finishes at step zero with full charge. State and evaluation results record `energyRemaining`, `energyUsed` and `terminationReason` (`goal`, `battery`, `step-budget`, or `null` during an unfinished episode). An interrupted benchmark records its completed prefix. The fitness formula still uses navigation measurements. Energy constrains how many steps a policy can take.

## Sensors

The default LiDAR-like sensor emits nine rays over a forward field of view of π radians, with maximum range 150 world units. Rays originate at the robot center. Readings therefore include the distance from the center to the robot's outer surface. Each ray reports the closest rectangle, circle, or world boundary. Slab intersections handle rectangles and quadratic intersections handle circles. A missed ray returns maximum range.

LiDAR readings are normalized to [0, 1]. For partial fans, the first and last rays lie on the edges. Odd counts have a forward ray, and even counts straddle the heading. A single ray always faces forward. A full circle uses unique directions separated by 2π / count and includes forward. The renderer uses the same bearings as the scanner. The reactive controller uses the forward hemisphere for side clearance and rays within ±30° for frontal proximity.

The goal sensor reports distance divided by the world's diagonal, and relative bearing divided by π. Bearing lies in [-1, 1]. Goal sensing can be disabled, in which case both goal values are zero. Forward velocity is divided by maximum wheel speed and angular velocity by maximum angular speed. Forward velocity reflects actual displacement, including collision blocking.

The network input order is:

```
[lidar[0], ..., lidar[n-1], goalDistance, goalBearing, linearVelocity, angularVelocity]
```

There are exactly `lidarCount + 4` inputs. No absolute position, obstacle coordinates, map identity, or destination coordinates are supplied to a controller.

## Controllers and neural genomes

All policies implement this interface:

```ts
interface RobotController {
  reset(scanner: ScannerGeometry): void;
  act(observation: RobotObservation): RobotAction;
}

interface RobotAction {
  leftWheel: number;
  rightWheel: number;
}
```

`reset` clears policy state at the start of each evaluation. Actions are normalized motor commands. Nonfinite commands are treated as zero, and finite commands outside [-1, 1] are clamped by the simulator.

The random baseline holds seeded random wheel commands for twenty physics steps. This allows coherent random exploration. Resetting it reconstructs the same command sequence. The reactive baseline steers toward the sensed goal bearing, turns toward clearer LiDAR sectors when an obstacle is near, and attempts a brief reversing turn after a stall. It has no map access. A visible safe route can still exceed the capabilities of this local policy.

The evolvable policy is a dense feedforward network with one hidden layer and two outputs. All hidden and output activations use `tanh`. The default architecture has 13 inputs, 14 hidden neurons, and two outputs, for 226 parameters. Initialization uses seeded Gaussian weights with layer-dependent variance and small Gaussian biases. No precomputed path or rule-based steering is embedded in the neural policy.

The flat genome stores each hidden neuron's input weights followed by its bias, then each output neuron's hidden weights followed by its bias. The parameter count is:

```
(inputs + 1) * hidden + (hidden + 1) * 2
```

`NeuralController` copies and validates its genome on construction. Inference is deterministic. A zero genome produces zero wheel commands. Serialized controllers must preserve both the flat genome and its architecture.

## Reproducibility

`SeededRandom` uses Mulberry32 with an explicit unsigned 32-bit state. Gaussian samples use the Box–Muller transform without a cached second sample, so the single saved integer fully determines all subsequent uniform and Gaussian values. Environment variation, controller initialization, random baselines, and genetic operations use explicit seeded generators.

The same code, experiment configuration, seed, and execution conditions reproduce the same simulation trajectory. Throughput and duration metrics depend on the machine and are not deterministic scientific outputs.

## Adding a course

Add a `World` template in `src/environments/Course.ts` with a unique ID, display name, dimensions, safe starting pose, target region, and obstacles. List checkpoints in the order robots should traverse them. The `defineCourses` registry supplies the `BuiltinCourseId` type, the `COURSE_IDS` list, the `isCourseId` validator and the `COURSES` options used for selection and previews. Append new templates to preserve the order used for choosing a held-out course. Run `npx vitest run src/tests/procedural.test.ts src/tests/robust-config.test.ts` to check the registry and suite validation. `getCourse` returns independent copies and applies the shared seeded starting-pose variation.

Keep the robot's entire disk clear of obstacles at both spawn and destination, including the five-unit starting-position variation. Ensure every intended passage is wider than twice the robot radius. Run the course-connectivity test and validate that the episode budget permits traversal at the configured speed. Geometric solvability alone does not guarantee that a short evolutionary run will discover a successful policy.

## Adding a controller or future learning algorithm

Implement `RobotController` in `src/controllers`, reset any policy state explicitly, and pass an instance to `Simulation`. Consume only `RobotObservation` and return a fresh `RobotAction`. Do not import a world or alter simulation state from the policy. The existing random and reactive controllers demonstrate stateless and stateful policies.

A future reinforcement-learning adapter can supply actions through a controller, advance `Simulation.step()`, and collect the next observation, episode result, and termination flag. Reward design can remain separate from the dynamics and sensor implementation. Recurrent policies may maintain memory inside their controller and clear it in `reset`. ONNX inference or external policy adapters would fit at the same boundary; they are not implemented in this version.
