import { canonicalScientificJson as canonical } from '../core/CanonicalJson';
import type { World } from '../core/types';

/** Ignore IDs, spawn jitter, and obstacle ordering when checking obstacle geometry. */
export function geometryKey(world: World): string {
  return canonical([world.width, world.height, world.obstacles.map(obstacle => canonical(obstacle)).sort()]);
}
