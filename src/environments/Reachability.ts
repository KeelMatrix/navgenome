import type { Obstacle, Vec2, World } from '../core/types';

export interface ReachabilityOptions { robotRadius: number; safetyMargin: number; gridSize: number; maxCells?: number }
export interface ReachabilityResult { reachable: boolean; reason: string; visitedCells: number; path: Vec2[] }
export const MAX_REACHABILITY_CELLS = 200_000;

const finite = (value: number): boolean => typeof value === 'number' && Number.isFinite(value);

function pointClear(world: World, point: Vec2, clearance: number): boolean {
  if (point.x <= clearance || point.y <= clearance || point.x >= world.width - clearance || point.y >= world.height - clearance) return false;
  return world.obstacles.every(obstacle => {
    if (obstacle.kind === 'circle') return Math.hypot(point.x - obstacle.x, point.y - obstacle.y) > obstacle.radius + clearance;
    // Square expansion is conservative at rectangle corners.
    return point.x < obstacle.x - clearance || point.x > obstacle.x + obstacle.width + clearance || point.y < obstacle.y - clearance || point.y > obstacle.y + obstacle.height + clearance;
  });
}

function segmentHitsObstacle(a: Vec2, b: Vec2, obstacle: Obstacle, clearance: number): boolean {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (obstacle.kind === 'circle') {
    const squaredLength = dx * dx + dy * dy;
    const t = squaredLength === 0 ? 0 : Math.max(0, Math.min(1, ((obstacle.x - a.x) * dx + (obstacle.y - a.y) * dy) / squaredLength));
    return Math.hypot(a.x + t * dx - obstacle.x, a.y + t * dy - obstacle.y) <= obstacle.radius + clearance;
  }
  let enter = 0;
  let leave = 1;
  for (const [origin, direction, low, high] of [[a.x, dx, obstacle.x - clearance, obstacle.x + obstacle.width + clearance], [a.y, dy, obstacle.y - clearance, obstacle.y + obstacle.height + clearance]]) {
    if (Math.abs(direction!) < 1e-12) {
      if (origin! < low! || origin! > high!) return false;
    } else {
      const t1 = (low! - origin!) / direction!;
      const t2 = (high! - origin!) / direction!;
      enter = Math.max(enter, Math.min(t1, t2));
      leave = Math.min(leave, Math.max(t1, t2));
      if (enter > leave) return false;
    }
  }
  return enter <= leave;
}

/** Every point of this segment must clear all inflated obstacles and boundaries. */
export function isSegmentClear(world: World, from: Vec2, to: Vec2, clearanceRadius: number): boolean {
  return pointClear(world, from, clearanceRadius) && pointClear(world, to, clearanceRadius)
    && !world.obstacles.some(obstacle => segmentHitsObstacle(from, to, obstacle, clearanceRadius));
}

/** Validate physical geometry before allocating a reachability grid. */
export function validateWorldGeometry(world: World, clearanceRadius: number): string[] {
  const errors: string[] = [];
  if (!finite(clearanceRadius) || clearanceRadius <= 0) return ['Clearance radius must be positive and finite'];
  if (!finite(world.width) || !finite(world.height) || world.width <= 0 || world.height <= 0) return ['World dimensions must be positive and finite'];
  if (!Array.isArray(world.obstacles) || world.obstacles.length > 1000) return ['World must contain at most 1000 obstacles'];
  for (let index = 0; index < world.obstacles.length; index++) {
    const obstacle = world.obstacles[index]!;
    if (!finite(obstacle.x) || !finite(obstacle.y)) { errors.push(`Obstacle ${index} has invalid position`); continue; }
    if (obstacle.kind === 'circle') {
      if (!finite(obstacle.radius) || obstacle.radius <= 0 || obstacle.x - obstacle.radius < 0 || obstacle.y - obstacle.radius < 0 || obstacle.x + obstacle.radius > world.width || obstacle.y + obstacle.radius > world.height) errors.push(`Obstacle ${index} has invalid radius or lies outside boundaries`);
    } else if (obstacle.kind === 'rect') {
      if (!finite(obstacle.width) || !finite(obstacle.height) || obstacle.width <= 0 || obstacle.height <= 0 || obstacle.x < 0 || obstacle.y < 0 || obstacle.x + obstacle.width > world.width || obstacle.y + obstacle.height > world.height) errors.push(`Obstacle ${index} has invalid dimensions or lies outside boundaries`);
    } else errors.push(`Obstacle ${index} has unsupported shape`);
  }
  if (!world.spawn || !finite(world.spawn.x) || !finite(world.spawn.y) || !finite(world.spawn.heading)) errors.push('Spawn must be a finite pose');
  if (!world.goal || !finite(world.goal.x) || !finite(world.goal.y) || !finite(world.goal.radius) || world.goal.radius <= 0) errors.push('Goal must have a finite position and positive radius');
  if (errors.length) return errors;
  if (!pointClear(world, world.spawn, clearanceRadius)) errors.push('Spawn safety region is obstructed');
  if (!pointClear(world, world.goal, clearanceRadius + world.goal.radius)) errors.push('Goal region and robot clearance are obstructed');
  if (!Array.isArray(world.checkpoints) || world.checkpoints.length > 1000 || world.checkpoints.some(checkpoint => !finite(checkpoint.x) || !finite(checkpoint.y) || !finite(checkpoint.radius) || checkpoint.radius <= 0 || checkpoint.x < 0 || checkpoint.y < 0 || checkpoint.x > world.width || checkpoint.y > world.height)) errors.push('Checkpoints must be finite, positive-radius regions within boundaries');
  return errors;
}

/** Four-connected BFS with exact segment checks, including spawn/goal connectors. */
export function validateReachability(world: World, options: ReachabilityOptions): ReachabilityResult {
  const failure = (reason: string, visitedCells = 0): ReachabilityResult => ({ reachable: false, reason, visitedCells, path: [] });
  if (!finite(options.robotRadius) || options.robotRadius <= 0 || !finite(options.safetyMargin) || options.safetyMargin < 0 || !finite(options.gridSize) || options.gridSize <= 0) return failure('Invalid reachability options');
  const clearance = options.robotRadius + options.safetyMargin;
  const errors = validateWorldGeometry(world, clearance);
  if (errors.length) return failure(errors.join('; '));
  const columns = Math.floor(world.width / options.gridSize) + 1;
  const rows = Math.floor(world.height / options.gridSize) + 1;
  const cellCount = columns * rows;
  const maxCells = options.maxCells ?? MAX_REACHABILITY_CELLS;
  if (!Number.isInteger(maxCells) || maxCells < 1 || maxCells > MAX_REACHABILITY_CELLS || !Number.isSafeInteger(cellCount) || cellCount > maxCells) return failure(`Reachability grid exceeds ${Math.min(maxCells, MAX_REACHABILITY_CELLS)} cells`);
  if (isSegmentClear(world, world.spawn, world.goal, clearance)) return { reachable: true, reason: 'Direct safe route', visitedCells: 0, path: [{ x: world.spawn.x, y: world.spawn.y }, { x: world.goal.x, y: world.goal.y }] };
  const status = new Uint8Array(cellCount); // 0 unknown, 1 blocked, 2 free
  const parents = new Int32Array(cellCount).fill(-2);
  const queue = new Int32Array(cellCount);
  const coordinate = (index: number): Vec2 => ({ x: (index % columns) * options.gridSize, y: Math.floor(index / columns) * options.gridSize });
  const isFree = (index: number): boolean => {
    if (status[index] === 0) status[index] = pointClear(world, coordinate(index), clearance) ? 2 : 1;
    return status[index] === 2;
  };
  // Connect exact endpoints only to nearby nodes, checking the entire connector.
  const connectors = (point: Vec2): number[] => {
    const indices: number[] = [];
    const centerX = Math.floor(point.x / options.gridSize);
    const centerY = Math.floor(point.y / options.gridSize);
    for (let y = centerY - 1; y <= centerY + 2; y++) {
      for (let x = centerX - 1; x <= centerX + 2; x++) {
        if (x < 0 || y < 0 || x >= columns || y >= rows) continue;
        const index = y * columns + x;
        if (isFree(index) && isSegmentClear(world, point, coordinate(index), clearance)) indices.push(index);
      }
    }
    return indices;
  };
  const starts = connectors(world.spawn);
  const targets = new Set(connectors(world.goal));
  if (!starts.length || !targets.size) return failure('Exact spawn or goal cannot connect safely to the grid');
  let end = -1;
  let head = 0;
  let tail = 0;
  for (const start of starts) { parents[start] = -1; queue[tail++] = start; }
  while (head < tail) {
    const current = queue[head++]!;
    if (targets.has(current)) { end = current; break; }
    const x = current % columns;
    const y = Math.floor(current / columns);
    const neighbors = [x > 0 ? current - 1 : -1, x + 1 < columns ? current + 1 : -1, y > 0 ? current - columns : -1, y + 1 < rows ? current + columns : -1];
    for (const next of neighbors) {
      if (next < 0 || parents[next] !== -2 || !isFree(next) || !isSegmentClear(world, coordinate(current), coordinate(next), clearance)) continue;
      parents[next] = current;
      queue[tail++] = next;
    }
  }
  if (end < 0) return failure('No safe grid route from spawn to goal', head);
  const path: Vec2[] = [{ x: world.goal.x, y: world.goal.y }];
  for (let index = end; index >= 0; index = parents[index]!) path.push(coordinate(index));
  path.push({ x: world.spawn.x, y: world.spawn.y });
  path.reverse();
  return { reachable: true, reason: 'Safe four-connected grid route', visitedCells: head, path };
}
