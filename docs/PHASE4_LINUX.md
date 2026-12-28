# Personal Garage and Academy on Linux

> Historical verification record. Screenshots, navigation, dependencies and results reflect the revision tested. See the [current reproduction steps](../CONTRIBUTING.md#local-verification).

Verification used local Docker Desktop 29.7.2, Debian 12.15 for linux/amd64, Node 24.21.0, npm 11.19.0, V8 13.6.233.17-node.53 and Playwright's native Chromium 159.0.8154.6. The development baseline was `ce9a3030ddf38d4fb5ff762cb4286b41cc6e52d5`. All containers and images created for these runs carry `org.navgenome.verification=garage4-2411-c708`. Commands below are standalone PowerShell one-liners run from the checkout.

## First integration

The source tree was clean at `d7720a8aebac784a3740b73db6e05c984d5e86e3`. The frozen install preserved lockfile SHA-256 `f64126c2dcc1f0aed28bff10d922fe63e6864583c89056939b84ba0a37ff5c77`. All 295 tests across 27 files passed, followed by TypeScript, production bundling and all headless CLI gates. Repeated reference benchmark SHA-256 was `eec97a4fd6596fd36975dac6e0857a00696681c312c1cb76ca9bd09267860fc7`. The headless gate separately checked frozen controller replay, complete training regeneration, and serialized flight replay and mutation regeneration for the Academy experiment.

The initial production browser run passed 38 of 40 cases. One fixture supplied completed assignments in a different order from the validated campaign record. A second test searched for the narrow Garage's flight picker by the entire nested label text. The saved flight was visible and survived reload. The corrected tests use canonical campaign data and the accessible combobox name.

```powershell
docker build --target dependencies --label org.navgenome.verification=garage4-2411-c708 -t navgenome-g4-c708-deps .
@('FROM navgenome-g4-c708-deps','RUN npm exec playwright install -- --with-deps --only-shell chromium') -join [char]10 | docker build -f - --label org.navgenome.verification=garage4-2411-c708 -t navgenome-g4-c708-chromium .
@('FROM navgenome-g4-c708-chromium','WORKDIR /app','ENV NODE_OPTIONS=--max-old-space-size=768','COPY . .') -join [char]10 | docker build --label org.navgenome.verification=garage4-2411-c708 -t navgenome-g4-c708-suite -f - .
docker run -d --name navgenome-g4-c708-headless --label org.navgenome.verification=garage4-2411-c708 --cpus 2 --memory 1280m --pids-limit 120 navgenome-g4-c708-suite sh -ec 'node --version && npm --version && node -p process.versions.v8 && npm run verify:install && npm run verify:headless'
docker build --target runtime --build-arg BASE=/navgenome/ --label org.navgenome.verification=garage4-2411-c708 -t navgenome-g4-c708-runtime .
docker run -d --name navgenome-g4-c708-browser --label org.navgenome.verification=garage4-2411-c708 --cpus 2 --memory 1536m --pids-limit 160 --shm-size 256m navgenome-g4-c708-suite npm run verify:browser
```

## Observed browser-to-CLI evidence

The Linux browser generated the artifacts under its container's private temporary directory. The following CLI invocations used those exact files. Discrete transitions and outcomes matched for all four serialized flights. The original continuous roundoff bound was `1e-7`.

| Recomputed in Linux Node from the Chromium download | Result |
| --- | --- |
| Published initial winner, selected parent, mutation offspring (three independently replayed flights) | Within roundoff for all three. Maximum continuous drifts were 1.1368683772161603e-13, 1.0500116331968457e-9, and 1.0606981959426776e-10. |
| Seed-7 single mutation regenerated from serialized parent | All 66 offspring parameters matched exactly. |
| User-trained champion's failed evaluation case 1, serialized weights | Failed again with maximum continuous drift 2.6261659513693303e-11. Opt-in roundoff verification exited 0. |
| Full genetic experiment regenerated from the browser training configuration | Mismatch including strict initial genome identity. Maximum reported continuous drift was 5.059064278611913e-12. The CLI exited 1 even with opt-in roundoff. |

```powershell
docker exec navgenome-g4-c708-browser node --import tsx scripts/academy.ts verify /tmp/navgenome-browser-PKVSPr/test-results/academy-a-bounded-mutation-508ab-erialized-offspring-weights/browser-mutation.json --allow-roundoff --regenerate-mutation
docker exec navgenome-g4-c708-browser node --import tsx scripts/mission-train.ts replay /tmp/navgenome-browser-PKVSPr/test-results/mission-training-train-a-m-fab8d-d-fly-the-portable-champion/trained.json --group evaluation --case 1 --allow-roundoff
docker exec navgenome-g4-c708-browser node --import tsx scripts/mission-train.ts verify /tmp/navgenome-browser-PKVSPr/test-results/mission-training-train-a-m-fab8d-d-fly-the-portable-champion/trained.json --allow-roundoff
```

## Diagnostic bookmarks and accessible flight selection

The application, workers, CLI and unit suite were built from `4c5b5211cdca93bd8ab33c48a9589851d8488f0c`. Frozen install preserved the same lock SHA-256. The headless gate passed 297 tests across 27 files, the production build, all mission and training CLI gates, plus the personal library and Academy CLI checks. The measured genetic seed 1 progressed from 149.56226685952032 to 2832.81311297446 in 107254 ticks. Reference benchmark SHA-256 matched the first run.

Only `browser/missions.spec.ts` changed in `ceac510`, correcting the pinned-flight selector. The earlier browser worker was stopped after it reached case 18 with that superseded selector. The corrected browser job mounted that file read-only and passed all 40 journeys in 2.5 minutes. The separate release smoke check ran as UID 1000 with a read-only root filesystem, all capabilities dropped and no-new-privileges. Docker bound host port 59906 on loopback only. Requests succeeded for `/navgenome/`, the bundled application and Academy and all three JavaScript module worker assets.

```powershell
@('FROM navgenome-g4-c708-chromium','WORKDIR /app','ENV NODE_OPTIONS=--max-old-space-size=768','COPY . .') -join [char]10 | docker build --label org.navgenome.verification=garage4-2411-c708 -t navgenome-g4-c708-final -f - .
docker run -d --name navgenome-g4-c708-final-headless --label org.navgenome.verification=garage4-2411-c708 --cpus 2 --memory 1280m --pids-limit 120 navgenome-g4-c708-final sh -ec 'npm run verify:install && npm run verify:headless'
docker build --target runtime --build-arg BASE=/navgenome/ --label org.navgenome.verification=garage4-2411-c708 -t navgenome-g4-c708-final-runtime .
docker run -d --name navgenome-g4-c708-server --label org.navgenome.verification=garage4-2411-c708 --read-only --cap-drop ALL --security-opt no-new-privileges=true --cpus 1 --memory 192m --pids-limit 64 -p 127.0.0.1::4173 navgenome-g4-c708-final-runtime
docker exec navgenome-g4-c708-server id -u
docker port navgenome-g4-c708-server 4173/tcp
docker container inspect navgenome-g4-c708-server --format '{{.HostConfig.ReadonlyRootfs}} {{.Config.User}} {{.HostConfig.SecurityOpt}} {{.HostConfig.CapDrop}}'
docker exec navgenome-g4-c708-server ls dist/assets
docker run -d --name navgenome-g4-c708-verified-browser --label org.navgenome.verification=garage4-2411-c708 --cpus 2 --memory 1536m --pids-limit 160 --shm-size 256m --mount "type=bind,source=$PWD/browser/missions.spec.ts,target=/app/browser/missions.spec.ts,readonly" navgenome-g4-c708-final npm run verify:browser
```

## Final release

Windows acceptance found a Garage editing race when a name edit immediately preceded a cosmetic change. The fix was `5e1faed3623f0a9b714e087108a645c6fae5bf2c`. The rebuilt Linux test and production images used that same application, tests and recorded fixtures. Frozen install preserved the lockfile hash above. All 297 tests in 27 files, TypeScript and production build, eight campaign CLI fixtures, training, personal collection, mutation and benchmark checks passed. The reconstructed seed-1 training run selected the same measured champion. Serialized-controller replay was exact on the same runtime.

The release server ran as user `node`, UID 1000, with a read-only root filesystem, all capabilities dropped and no-new-privileges. Its only published port was `127.0.0.1:60179`. Under `/navgenome/` the index returned HTTP 200 with 633 bytes of HTML. Each JavaScript request also returned HTTP 200 with the correct MIME type. The app bundle was 563394 bytes, Academy was 16225 bytes, TrainingWorker was 23528 bytes, MissionTrainingWorker was 55735 bytes and BenchmarkWorker was 33284 bytes.

The full `npm run verify:browser` gate passed all 40 cases in 2.1 minutes. A second independent Chromium worker then exercised all 40 journeys against the non-root release server. Its Playwright JSON recorded 40 expected, zero skipped, zero unexpected, zero flaky, zero top-level errors and 123124.378 ms duration. This included module-worker training and recovery, tick bookmarks, archived controller/flight replay, isolated-profile imports, competing tabs, quota recovery and narrow keyboard journeys.

```powershell
@('FROM navgenome-g4-c708-chromium','WORKDIR /app','ENV NODE_OPTIONS=--max-old-space-size=768','COPY . .') -join [char]10 | docker build --label org.navgenome.verification=garage4-2411-c708 -t navgenome-g4-c708-garage -f - .
docker run -d --name navgenome-g4-c708-garage-headless --label org.navgenome.verification=garage4-2411-c708 --cpus 2 --memory 1280m --pids-limit 120 navgenome-g4-c708-garage sh -ec 'npm run verify:install && npm run verify:headless'
docker build --target runtime --build-arg BASE=/navgenome/ --label org.navgenome.verification=garage4-2411-c708 -t navgenome-g4-c708-garage-runtime .
docker run -d --name navgenome-g4-c708-garage-server --label org.navgenome.verification=garage4-2411-c708 --read-only --cap-drop ALL --security-opt no-new-privileges=true --cpus 1 --memory 192m --pids-limit 64 -p 127.0.0.1::4173 navgenome-g4-c708-garage-runtime
docker exec navgenome-g4-c708-garage-server id -u
docker port navgenome-g4-c708-garage-server 4173/tcp
docker container inspect navgenome-g4-c708-garage-server --format '{{.HostConfig.ReadonlyRootfs}} {{.Config.User}} {{.HostConfig.SecurityOpt}} {{.HostConfig.CapDrop}}'
docker exec navgenome-g4-c708-garage-server ls dist/assets
docker run -d --name navgenome-g4-c708-garage-browser --label org.navgenome.verification=garage4-2411-c708 --cpus 2 --memory 1536m --pids-limit 160 --shm-size 256m navgenome-g4-c708-garage npm run verify:browser
docker create --name navgenome-g4-c708-release-browser --label org.navgenome.verification=garage4-2411-c708 --network container:navgenome-g4-c708-garage-server --cpus 2 --memory 1536m --pids-limit 160 --shm-size 256m -e NAVGENOME_BROWSER_URL=http://127.0.0.1:4173/navgenome/ -e PLAYWRIGHT_JSON_OUTPUT_FILE=/tmp/garage4-release-results.json navgenome-g4-c708-garage node node_modules/@playwright/test/cli.js test --workers=1 --reporter=line,json
docker start navgenome-g4-c708-release-browser
```

## Local resource ledger

Before the task, Docker reported 14 images (15.06 GB), one running container, six volumes (1.196 GB) and 263 shared build cache entries (30.69 GB). Every image below had exactly one task tag. Each container was inspected by ID, name, label and state. No project volume was created.

| Asset | Inspected task IDs |
| --- | --- |
| Frozen dependency and Chromium images | `569388109c6d`, `8f62b353671f` |
| First test and release images | `d1a3c853a35b`, `7957f40adc5e` |
| Bookmark test and release images | `abfa3cf068bb`, `93c951506554` |
| Final test and non-root release images | `4a3db4c03c15`, `46fe5778f2e3` |
| First headless and browser jobs | `fabe1d03729d`, `f3dfb71052f0` |
| Bookmark headless, superseded browser, server, corrected browser | `d22ca6489e93`, `ec15492bb021`, `ce11a49bb41c`, `943c4558f8ba` |
| Final headless, server, browser and independent release browser | `26779e222474`, `b0069a5a6e81`, `25a4df1db2a0`, `a678c19ac7b3` |

Cleanup removed these ten containers and eight images after inspecting labels, image tags, exit state and ancestor usage. The final label queries returned zero containers and zero images. The shared daemon had 14 images (15.06 GB), one running container, six volumes and 285 shared build cache entries (31.55 GB). Shared caches and volumes were left in place. Temporary host copies of the failed narrow-browser context and release JSON were removed. The focused native Academy rerun cleaned its successful work directory; its earlier failed output directory was inspected and removed separately.

```powershell
docker container ls -a --filter label=org.navgenome.verification=garage4-2411-c708 --format '{{.ID}} {{.Names}} {{.Status}}'
docker image ls --filter label=org.navgenome.verification=garage4-2411-c708 --format '{{.ID}} {{.Repository}}:{{.Tag}}'
docker container inspect a678c19ac7b3 25a4df1db2a0 b0069a5a6e81 26779e222474 943c4558f8ba ce11a49bb41c ec15492bb021 d22ca6489e93 f3dfb71052f0 fabe1d03729d --format '{{.Id}} {{.Name}} {{index .Config.Labels "org.navgenome.verification"}} {{.State.Status}} {{.State.ExitCode}}'
docker image inspect 46fe5778f2e3 4a3db4c03c15 93c951506554 abfa3cf068bb 7957f40adc5e d1a3c853a35b 8f62b353671f 569388109c6d --format '{{.Id}} {{json .RepoTags}} {{index .Config.Labels "org.navgenome.verification"}}'
docker stop b0069a5a6e81
docker container rm a678c19ac7b3 25a4df1db2a0 b0069a5a6e81 26779e222474 943c4558f8ba ce11a49bb41c ec15492bb021 d22ca6489e93 f3dfb71052f0 fabe1d03729d
docker container ls -a --filter ancestor=46fe5778f2e3 --filter ancestor=4a3db4c03c15 --filter ancestor=93c951506554 --filter ancestor=abfa3cf068bb --filter ancestor=7957f40adc5e --filter ancestor=d1a3c853a35b --filter ancestor=8f62b353671f --filter ancestor=569388109c6d --format '{{.ID}} {{.Image}}'
docker image rm --no-prune 46fe5778f2e3 4a3db4c03c15 93c951506554 abfa3cf068bb 7957f40adc5e d1a3c853a35b 8f62b353671f 569388109c6d
docker container ls -aq --filter label=org.navgenome.verification=garage4-2411-c708
docker image ls -q --filter label=org.navgenome.verification=garage4-2411-c708
docker system df
```
