# Procedural Slalom environments

The headless robustness subsystem adds versioned procedural environments without changing the original four courses. `createBuiltinDefinition` records a built-in course and its original seed. `instantiateEnvironment` delegates those definitions to the existing `getCourse`, so their geometry and small seeded spawn perturbations are preserved exactly.

Procedural definitions use generator version `slalom-v1`. The generator has its own seeded `SeededRandom` instance, independent of the genetic algorithm and controller randomness. It changes circle positions, radii, horizontal spacing, starting pose, and target height. Geometry is generated before evaluation and shared by all candidates in a training suite. No map solver supplies information to a neural controller.

## Geometry and difficulty

Two horizontal boundary walls define a central corridor. Circular islands alternate above and below its center. At the default 960 by 600 world size, the bands have these geometric parameters:

| Band | Circular islands | Total obstacles | Corridor width | Island radius | Offset from corridor center |
| --- | ---: | ---: | ---: | ---: | ---: |
| Easy | 3 | 5 | 468 | 28–42 | 70.2–112.32 |
| Medium | 4 | 6 | 360 | 38–54 | 36–64.8 |
| Hard | 5 | 7 | 252 | 48–65 | 60.48–80.64 |

Circle centers span 24% to 76% of world width with up to 1.8% width of independent horizontal jitter. The initial alternating side is seeded. Easy leaves broad open lanes; medium introduces larger islands near the direct route; hard narrows the corridor and places more islands close to its upper and lower edges, requiring tighter steering. Obstacles may meet or overlap a corridor wall; validation accepts only layouts with a remaining safe route.

These are geometric bands, not measured controller-difficulty rankings. A particular controller can succeed on one hard layout and fail on an easy layout. The report must use actual episode outcomes to describe learned navigation ability.

World dimensions are configurable. Corridor width scales with height, island radii scale by `min(width / 960, height / 600)`, and horizontal locations scale with width. Robot radius and safety margin remain explicit world-unit values. Consequently, an unusually large robot in a small world may have no valid layout within the attempt budget.

## Identity and reconstruction

Every definition includes a canonical identity. A procedural identity includes the generator version, family, difficulty, unsigned 32-bit seed, width, height, robot radius, safety margin, grid spacing, and attempt budget. All parameters are included even when they affect validation or retry behavior rather than the first geometry sample.

For example:

```
slalom-v1:slalom:medium:42:w960:h600:r9:m4:g12:a32
```

`parseEnvironmentDefinition` requires the complete schema. It rejects missing or unknown fields, unsupported versions or families, invalid numeric ranges, and IDs that do not match their metadata. Parsing reconstructs a canonical definition rather than trusting an arbitrary supplied ID. `instantiateEnvironment` parses again before reconstructing the world.

Definitions contain enough information to recreate accepted geometry and the number of attempts exactly. They do not silently fall back to another map. A future change to generation, geometry, or acceptance semantics requires a new generator version rather than modifying the interpretation of `slalom-v1`.

## Conservative reachability validation

Validation first checks finite positive dimensions, finite spawn and goal positions, valid obstacle dimensions, and obstacles contained in world boundaries. The entire spawn clearance disk must be unobstructed. The goal region is checked with its own radius plus robot clearance, so the destination and space for the robot remain clear. Checkpoints must have valid finite geometry inside the world.

The required clearance is:

```
clearanceRadius = robotRadius + safetyMargin
```

Defaults are robot radius 9, safety margin 4, and grid spacing 12. Circles are expanded by the clearance radius. Rectangles are expanded into axis-aligned rectangles by the same amount; their square expanded corners are deliberately more conservative than exact rounded Minkowski corners. World boundaries also enforce clearance.

The validator first tests an exact straight segment between spawn and goal. If blocked, it performs deterministic four-connected breadth-first search. Every visited node must be free. Every traversed edge is checked over its entire segment against expanded circles and rectangles, preventing a thin obstacle between grid nodes from being missed. There are no diagonal grid edges, so there is no diagonal corner cutting.

The exact spawn and exact goal are connected to nearby grid nodes only when their entire connector segments are safe. The search does not simply round an endpoint to a free cell. A returned route includes those exact endpoint connectors and every safe grid edge.

This validation is conservative: a coarse grid or expanded rectangle corner can reject a world that has a valid continuous path. Acceptance establishes a collision-free geometric path for the stated clearance. It does not prove that a controller can find that path, that a feedforward policy has enough memory, or that the configured episode duration allows a successful traversal.

## Bounded work and failure

The default attempt budget is 32; permitted budgets range from 1 to 64. Each invalid candidate consumes a deterministic part of the same environment PRNG stream, and the next candidate is checked. Exhaustion raises an error containing the identity, exact attempt budget, and last validation reason. There is no fallback layout and no unbounded retry loop.

The reachability grid is capped at 200,000 cells before allocation. BFS uses bounded typed arrays and visits each cell at most once. World geometry is capped at 1,000 obstacles for this validator. Default procedural worlds use only five to seven obstacles.

Generation parameter ranges are:

| Parameter | Permitted range |
| --- | --- |
| Width | Integer 480–1,920 |
| Height | Integer 320–1,200 |
| Robot radius | 2–30 |
| Safety margin | 0–30 |
| Grid spacing | 4–64 |
| Maximum attempts | Integer 1–64 |

The CLI may impose tighter limits. Parameter validity does not guarantee that a solvable layout exists for every combination; bounded failure is an intentional outcome for incompatible dimensions and clearance settings.

## APIs and tests

`src/environments/ProceduralCourse.ts` exports the definition factories, strict parser, instance constructor, default parameters, generator version, and difficulty geometry constants. `src/environments/Reachability.ts` exports geometry validation, reachability validation, and the segment-clearance predicate.

The focused tests cover identical-seed reconstruction, different-seed obstacle variation, metadata identity, malformed definitions, all three bands over thirty seeds each, original built-in course parity, valid path segments, safe endpoint connection, obstacle inflation, thin barriers between grid nodes, bounded grid allocation, and deterministic generation exhaustion. A geometric test result must remain separate from training and unseen-validation performance.
