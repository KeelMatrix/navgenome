import type { World } from '../core/types';
import { SeededRandom } from '../core/Random';

function defineCourses<Id extends string>(worlds: (World & { id: Id })[]) {
  const ids = new Set<string>();
  for (const { id } of worlds) {
    if (!/^[a-z][a-z0-9-]*$/.test(id) || ids.has(id)) throw new Error('Invalid or duplicate course ID: ' + id);
    ids.add(id);
  }
  return worlds;
}

const templates = defineCourses([
  {
    id: 'open-field', name: 'Open Field', description: 'Learn goal-directed motion across an open arena.',
    width: 960, height: 600, spawn: { x: 85, y: 300, heading: 0 }, goal: { x: 875, y: 300, radius: 26 },
    obstacles: [], checkpoints: [{ x: 480, y: 300, radius: 120 }],
  },
  {
    id: 'slalom', name: 'Slalom', description: 'Steer between staggered islands using distance sensors.',
    width: 960, height: 600, spawn: { x: 85, y: 300, heading: 0 }, goal: { x: 875, y: 300, radius: 26 },
    obstacles: [
      { kind: 'circle', x: 275, y: 262, radius: 55 },
      { kind: 'circle', x: 480, y: 342, radius: 60 },
      { kind: 'circle', x: 685, y: 258, radius: 55 },
      { kind: 'rect', x: 380, y: 0, width: 38, height: 140 },
      { kind: 'rect', x: 580, y: 460, width: 38, height: 140 },
    ],
    checkpoints: [{ x: 340, y: 340, radius: 95 }, { x: 555, y: 255, radius: 95 }, { x: 760, y: 340, radius: 90 }],
  },
  {
    id: 'narrow-passages', name: 'Narrow Passages', description: 'Navigate a constrained S-shaped corridor with three turns.',
    width: 960, height: 600, spawn: { x: 85, y: 150, heading: 0 }, goal: { x: 875, y: 450, radius: 26 },
    obstacles: [
      { kind: 'rect', x: 245, y: 0, width: 40, height: 370 },
      { kind: 'rect', x: 475, y: 230, width: 40, height: 370 },
      { kind: 'rect', x: 705, y: 0, width: 40, height: 370 },
      { kind: 'rect', x: 0, y: 535, width: 960, height: 65 },
      { kind: 'rect', x: 0, y: 0, width: 960, height: 65 },
    ],
    checkpoints: [{ x: 320, y: 445, radius: 75 }, { x: 550, y: 155, radius: 75 }, { x: 780, y: 445, radius: 70 }],
  },
  {
    id: 'maze', name: 'Maze', description: 'A fixed maze with alternating passages and sensor-visible dead ends.',
    width: 960, height: 600, spawn: { x: 80, y: 120, heading: 0 }, goal: { x: 875, y: 470, radius: 26 },
    obstacles: [
      { kind: 'rect', x: 245, y: 0, width: 32, height: 365 },
      { kind: 'rect', x: 475, y: 235, width: 32, height: 365 },
      { kind: 'rect', x: 705, y: 0, width: 32, height: 365 },
      { kind: 'rect', x: 0, y: 290, width: 150, height: 28 },
      { kind: 'rect', x: 277, y: 200, width: 105, height: 28 },
      { kind: 'rect', x: 600, y: 365, width: 105, height: 28 },
      { kind: 'rect', x: 737, y: 190, width: 125, height: 28 },
    ],
    checkpoints: [{ x: 315, y: 440, radius: 80 }, { x: 545, y: 155, radius: 80 }, { x: 785, y: 445, radius: 75 }],
  },
]);

export type BuiltinCourseId = typeof templates[number]['id'];
export const COURSE_IDS = templates.map(course => course.id);
export function isCourseId(value: unknown): value is BuiltinCourseId {
  return COURSE_IDS.some(id => value === id);
}

export const COURSES = templates.map(({ id, name, description, width, height }) => ({ id, name, description, width, height }));

/** Fixed geometry; seeded ±5-unit spawn jitter and ±0.1-radian heading perturbation. */
export function getCourse(id: string, seed = 42): World {
  const template = templates.find(course => course.id === id);
  if (!template) throw new Error(`Unknown course: ${id}`);
  const rng = new SeededRandom(seed);
  return { ...template, spawn: { x: template.spawn.x + (rng.next() * 2 - 1) * 5, y: template.spawn.y + (rng.next() * 2 - 1) * 5, heading: template.spawn.heading + (rng.next() * 2 - 1) * 0.1 }, goal: { ...template.goal }, obstacles: template.obstacles.map(obstacle => ({ ...obstacle })), checkpoints: template.checkpoints.map(checkpoint => ({ ...checkpoint })) };
}
