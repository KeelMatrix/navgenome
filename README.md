# NavGenome

[![CI on main](https://github.com/KeelMatrix/navgenome/actions/workflows/verify.yml/badge.svg?branch=main&event=push)](https://github.com/KeelMatrix/navgenome/actions/workflows/verify.yml?query=branch%3Amain)

**Can a robot that learned one course find its way through another?** NavGenome is an experimental robotics playground. Breed a better driver in your browser, then put it to the test.

**[Play NavGenome](https://keelmatrix.github.io/navgenome/)** · [Run locally](#run-locally) · [Field guide](docs/GUIDE.md) · [Validation](docs/VALIDATION.md)

[![Play NavGenome — Slalom training and a transfer attempt on Narrow Passages, recorded at roughly three times normal speed](docs/images/discover.gif)](https://keelmatrix.github.io/navgenome/)

## Take the challenge

1. **Pick a course.** Choose Open Field, Maze or Narrow Passages. Predict whether the best Slalom driver will reach the green target.
2. **Watch robots evolve.** Each trail is an independent drive. Six generations of 24 robots compete on Slalom. Compare the first generation’s best driver in blue with the overall winner in gold.
3. **Test on a new course.** The winner gets one attempt with its steering rules frozen.
4. **Train to beat this course.** Choose how often the network weights should mutate. The original winner joins 23 random drivers for six generations on your chosen course. Can the new driver beat the original on the same track?

The simulation runs in your browser. Discover uses seed 7 for evolution and starting pose so you can repeat the challenge. For measured results, including the hand-written driver, see [the comparison](docs/VALIDATION.md#discover). For a broader test, see [20 independent training runs](docs/ROBUST_TRAINING.md#transfer-across-training-seeds).

## Which course will the robot finish?

The same robot gets 25 seconds on each course. Its steering rules stay fixed. It reaches just one green target. **Pick A or B** before you look at the paths.

![Two Slalom courses run left to right. The first obstacle is below the centerline on A and above it on B.](docs/images/transfer-prediction.png)

<details>
<summary><strong>Reveal the paths and compare the results</strong></summary>

![Gold paths from the recorded controller. A reaches the goal in 1,114 ticks. B stalls at the second obstacle and times out at 1,500 ticks.](docs/images/transfer-reveal.png)

**Course A.** The robot clears all four obstacles without contact. On B it gets stuck on the second obstacle. The obstacle blocks movement for 1,200 of the 1,500 ticks.

To replay these runs, open [NavGenome](https://keelmatrix.github.io/navgenome/) and choose **Research tools → Transfer lab**. Use the bundled generalist on **Medium** with seed `582326639` for A or `1681882769` for B. This [recorded controller](docs/TRANSFER_LAB.md#interpreting-results) trained on several layouts, unlike the Slalom winner in Discover.

</details>

## Build a robot or take a rescue assignment

| [Garage](docs/GARAGE.md) | [Rescue missions](docs/MISSIONS.md) |
| --- | --- |
| [![Robot workbench with starter designs and parts](docs/images/garage-workshop.png)](docs/images/garage-workshop.png) | [![Pocket Navigator collecting a medical kit on Supply Run](docs/images/supply-run.png)](docs/images/supply-run.png) |
| Choose **Try the gate** and compare motors on the same route. | Try **Supply Run**. Collect the medical kit and deliver it to the hospital. |

Save a robot or an [Academy](docs/ACADEMY.md) comparison, or finish a mission. When you return, Discover shows your saved work and suggests a challenge. The guided training run itself resets when you leave. Export [saved work](docs/PERSONAL_GARAGE.md) before switching browsers or sites.

## Run locally

Use Node.js 22.12+ in the 22.x series, 24.x or 26.x with npm. From the repository root, run

```sh
npm ci
npm run dev
```

Open the local URL printed by Vite. Choose **Watch robots evolve** to start with the defaults.

## What the experiment measures

Each neural network converts distance readings, target information and motion into two wheel commands. Selection changes the network weights between generations. Reaching the goal beats every miss. [Evolution](docs/GUIDE.md#configure-an-evolution-run) lets you change the setup. [Transfer lab](docs/TRANSFER_LAB.md) compares controllers across layouts.

The [2D engine](docs/ENGINE.md) simplifies motion, sensors and energy use. Results can vary across JavaScript engines. This simulator has no validation for physical robots or safety-critical use.

## Contributing

Try a [good first issue](https://github.com/KeelMatrix/navgenome/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22) or [find a course that separates two steering strategies](https://github.com/KeelMatrix/navgenome/issues/3) directly in your browser. See [Contributing](CONTRIBUTING.md) for a small controller example, local checks and what to include in a report. Maintenance is best effort.

[MIT license](LICENSE) · [Third-party notices](public/THIRD-PARTY-NOTICES.txt)
