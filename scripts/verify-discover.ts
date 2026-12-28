import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { actionSeed, RandomController } from '../src/controllers/RandomController';
import { ReactiveController } from '../src/controllers/ReactiveController';
import { Simulation } from '../src/core/Simulation';
import { getCourse } from '../src/environments/Course';
import { Discovery, DISCOVERY, GENERATIONS, TEST_COURSE } from '../src/evolution/Discovery';
import { ENGINE_VERSION } from '../src/robust/CompletedEpisode';

function measure(sim: Simulation) {
  while (!sim.state.done) sim.step();
  const { terminationReason, steps, collisions, finalDistance } = sim.result();
  assert.ok(terminationReason);
  return { terminationReason, steps, contactSteps: collisions, finalDistance: Number(finalDistance.toFixed(2)) };
}

const { seed, populationSize, robot, courseId } = DISCOVERY;
const randomSeed = actionSeed(seed);
const demo = new Discovery();
demo.phase = 'training';
demo.advance((GENERATIONS + 1) * robot.maxSteps);
assert.ok(demo.done);
const first = measure(demo.trials[0]);
const champion = measure(demo.trials[1]);
demo.replay(true);
const transfer = measure(demo.trials[0]);
const courses = [courseId, TEST_COURSE].map((id, index) => {
  const world = getCourse(id, seed);
  return {
    id, name: world.name, winner: index === 0 ? champion : transfer,
    reactive: measure(new Simulation(world, robot, new ReactiveController())),
    random: measure(new Simulation(world, robot, new RandomController(randomSeed))),
  };
});
const fixture = {
  engine: ENGINE_VERSION, evolutionSeed: seed, poseSeed: seed, randomActionSeed: randomSeed,
  populationSize, generations: GENERATIONS, maxSteps: robot.maxSteps,
  successes: demo.runner.history.map(row => Math.round(row.successRate * populationSize)), first, courses,
};

function outcome(result: ReturnType<typeof measure>) {
  const end = { goal: 'Goal', 'step-budget': 'Time limit', battery: 'Battery empty' }[result.terminationReason];
  return `${end} at tick ${result.steps}, ${result.contactSteps} contact steps`;
}

const block = [
  '<!-- discover:start -->',
  `Evolution and starting pose use seed ${seed}. The random driver uses a separate action seed, ${randomSeed}. Each attempt has a ${robot.maxSteps}-tick limit.`,
  '',
  `Successes per generation (out of ${populationSize} drivers) were ${fixture.successes.join(', ')}.`,
  '',
  `| Driver | ${courses.map(course => course.name).join(' | ')} |`,
  '| --- | --- | --- |',
  ...(['winner', 'reactive', 'random'] as const).map(key => {
    const label = { winner: 'Frozen winner', reactive: 'Reactive', random: `Random, action seed ${randomSeed}` }[key];
    return `| ${label} | ${courses.map(course => outcome(course[key])).join(' | ')} |`;
  }),
  '<!-- discover:end -->',
].join('\n');
const dataPath = 'docs/fixtures/discovery.json';
const docPath = 'docs/VALIDATION.md';
const doc = readFileSync(docPath, 'utf8');
const region = /<!-- discover:start -->[\s\S]*?<!-- discover:end -->/;
const previous = doc.match(region)?.[0];
assert.ok(previous, 'Missing Discover measurement markers');
if (process.argv.length === 3 && process.argv[2] === '--write') {
  writeFileSync(dataPath, JSON.stringify(fixture, null, 2) + '\n');
  writeFileSync(docPath, doc.replace(previous, () => doc.includes('\r\n') ? block.replaceAll('\n', '\r\n') : block));
} else {
  assert.equal(process.argv.length, 2, 'Only --write is supported');
  assert.deepEqual(fixture, JSON.parse(readFileSync(dataPath, 'utf8')), 'Discover fixture is stale');
  assert.equal(previous.replaceAll('\r\n', '\n'), block, 'Discover table is stale');
}
console.log(`Discover measured ${courses.length} courses with pose seed ${seed} and random action seed ${randomSeed}.`);
