import type { Obstacle, Vec2, World } from './types';

export function intersectsObstacle(position: Vec2, radius: number, obstacle: Obstacle): boolean {
  if (obstacle.kind === 'circle') {
    return Math.hypot(position.x - obstacle.x, position.y - obstacle.y) < radius + obstacle.radius;
  }
  const nearestX = Math.max(obstacle.x, Math.min(position.x, obstacle.x + obstacle.width));
  const nearestY = Math.max(obstacle.y, Math.min(position.y, obstacle.y + obstacle.height));
  return (position.x - nearestX) ** 2 + (position.y - nearestY) ** 2 < radius ** 2;
}

export function collides(world: World, position: Vec2, radius: number): boolean {
  if (position.x < radius || position.y < radius || position.x > world.width - radius || position.y > world.height - radius) return true;
  return world.obstacles.some(obstacle => intersectsObstacle(position, radius, obstacle));
}
