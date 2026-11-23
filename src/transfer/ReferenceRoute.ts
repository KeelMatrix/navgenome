import type { Vec2 } from '../core/types';
import { DEFAULT_GENERATION_PARAMETERS } from '../environments/ProceduralCourse';
import { isSegmentClear, validateReachability } from '../environments/Reachability';
import type { EnvironmentInstance } from '../robust/types';

export interface ReferenceRoute {
  path: Vec2[];
  length: number;
  clearanceRadius: number;
  safetyMargin: number;
  robotRadius: number;
  reachable: boolean;
  reason: string;
}

/** Observer-only geometric reference. It is never an input to a controller. */
export function createReferenceRoute(environment: EnvironmentInstance): ReferenceRoute {
  const options = environment.definition.kind === 'procedural' ? environment.definition.parameters : {
    ...DEFAULT_GENERATION_PARAMETERS, robotRadius: environment.clearanceRadius - DEFAULT_GENERATION_PARAMETERS.safetyMargin,
  };
  const clearanceRadius = options.robotRadius + options.safetyMargin;
  const validation = validateReachability(environment.world, options);
  const metadata = { clearanceRadius, robotRadius: options.robotRadius, safetyMargin: options.safetyMargin };
  if (!validation.reachable || validation.path.length < 2) {
    return { ...metadata, path: [], length: 0, reachable: false, reason: validation.reason };
  }

  const path: Vec2[] = [{ ...validation.path[0]! }];
  let current = 0;
  let length = 0;
  while (current < validation.path.length - 1) {
    // At most 64 candidates per output vertex; every accepted shortcut is safe.
    let next = Math.min(current + 64, validation.path.length - 1);
    while (next > current && !isSegmentClear(environment.world, validation.path[current]!, validation.path[next]!, clearanceRadius)) next--;
    if (next === current) return { ...metadata, path: [], length: 0, reachable: false, reason: 'Reference route contains an unsafe segment.' };
    const from = validation.path[current]!;
    const to = validation.path[next]!;
    length += Math.hypot(to.x - from.x, to.y - from.y);
    path.push({ ...to });
    current = next;
  }
  return { ...metadata, path, length, reachable: true, reason: validation.reason };
}
