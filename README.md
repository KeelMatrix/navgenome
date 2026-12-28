# NavGenome

**Watch robots evolve, then change the course.** NavGenome is an experimental robotics playground that runs in your browser. Can a driver that learns to steer around three obstacles handle a maze of walls?

![Live training on Slalom, a replay of two generations, and a test on Narrow Passages](docs/images/discover.gif)

## Run locally

Use Node.js 22.12+ in the 22.x series, 24.x or 26.x with npm. From the repository root, run

```sh
npm ci
npm run dev
```

Open the local URL printed by Vite. Choose **Watch robots evolve**. Each trail shows a separate attempt to reach the green target. The robots can overlap because they run independently.

## Can the winner adapt?

1. **Watch** 24 robots try Slalom. Each neural network controls two wheels using distance sensors, target information and motion. Better drivers pass their network weights to the next generation, with random changes.
2. **Compare** the best first-generation driver in blue with the best of six generations in gold. Both get the same start and time budget.
3. **Test on a new course** moves the winning driver to Narrow Passages. Its weights stay fixed. Predict where it will get stuck before you press the button.

Discover uses seed 7, chosen to show both improvement and failure. The animation above is a sped-up screen recording. The app computes each run locally.

| Driver | Slalom | Narrow Passages |
| --- | --- | --- |
| Best of six generations | Reached target in 14.28 s | Timed out |
| Hand-written reactive driver | Reached target in 13.85 s | Timed out |
| Random wheel commands | Timed out | Timed out |

The first generation had no successes. One of 24 drivers succeeded in generation six. The reactive driver still finished faster. This example illustrates selection on one layout and says little about performance across many layouts. [Reproduce the comparison](CONTRIBUTING.md#reproduce-discover).

## Try another question

- **Does a faster motor save energy?** Open [Garage](docs/GARAGE.md) → **Try the gate**. Change the motor and compare two runs. [Academy](docs/ACADEMY.md) has four more experiments.
- **Can you complete a rescue on a smaller battery?** Try [Missions](docs/MISSIONS.md) → **Power Outage** with two battery sizes.
- **Did the driver learn the route?** Open **Research tools** → [Evolution](docs/GUIDE.md#configure-an-evolution-run) to change the seed, or [Transfer lab](docs/TRANSFER_LAB.md) to compare drivers across layouts.

## Scope and status

This experimental 2D simulator uses simplified motion, sensors and energy costs. It has no validation for physical robots or safety-critical use. Runs can differ across JavaScript engines. Discover resets when you leave. Saved designs and reports stay in this browser on this site unless exported.

[Field guide](docs/GUIDE.md) · [Validation](docs/VALIDATION.md) · [Engine](docs/ENGINE.md) · [Multi-environment training](docs/ROBUST_TRAINING.md) · [Saved robots and recovery](docs/PERSONAL_GARAGE.md)

## Contributing

Reproducible failures, clearer explanations, new courses and alternative drivers are welcome. See [Contributing](CONTRIBUTING.md) for a small controller example, local checks and what to include in a report. Maintenance is best effort.

[MIT license](LICENSE) · [Third-party notices](public/THIRD-PARTY-NOTICES.txt)
