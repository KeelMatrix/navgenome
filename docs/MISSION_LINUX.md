# Rescue campaign verification on Linux

> Historical verification record. Screenshots, navigation, dependencies and results reflect the revision tested. See the [current reproduction steps](../CONTRIBUTING.md#local-verification).

Application and test revision `ac2916b93784de0eb11c8e852c2c7590087dd949`, based on `25f4902e181bd469d1a19c4c89ad5fa9c8c51a06`. The Windows host ran Linux x64 Debian Bookworm containers on Docker Desktop Engine 29.7.2. The test image used Node 24.21.0, npm 11.19.0 and V8 13.6.233.17-node.53. Playwright 1.65.1 launched the Linux-native Google Chrome for Testing headless shell 159.0.8154.6.

## Frozen install and gates

| Gate | Measured result |
| --- | --- |
| `npm run verify:install` | 111 packages installed. Frozen lock SHA-256 `f64126c2dcc1f0aed28bff10d922fe63e6864583c89056939b84ba0a37ff5c77`. |
| `npm run verify:headless` | 234 tests passed across 19 files. TypeScript and production build passed. All eight mission CLI cases reproduced the discrete events, reason, steps and score. Same-runtime replay was exact. Repeated reports were byte-identical. |
| Existing headless workflows | Repeated two-layout benchmark file SHA-256 `d3b63b1f878cd581f787788717f8de7dc01c84ad7450b9e112b1ec8004ea8ee7`. Both ordinary and battery-limited benchmarks replayed exactly. The gate exercised robust training, held-out assessment, energy exhaustion, Transfer, evolution and Garage. |
| `npm run verify:browser` | All 21 production journeys passed with one worker in 1.1 minutes. The production bundle and workers loaded under `/navgenome/`. |

The campaign fixture covers six recommended successes and two battery failures. Its continuous measurements originate on Windows. Linux reproduced all eight within the existing absolute roundoff ceiling of `1e-7`. Event order, ticks and campaign outcomes have exact comparisons. [Measured fixture](fixtures/mission-outcomes.json)

Run each PowerShell command from the checkout. These names were unique to this verification.

```powershell
docker build --target dependencies --label org.navgenome.verification=rescue-2411-f556 -t navgenome-rescue-f556-deps .
@('FROM navgenome-rescue-f556-deps','RUN npm exec playwright install -- --with-deps --only-shell chromium') -join [char]10 | docker build -f - --label org.navgenome.verification=rescue-2411-f556 -t navgenome-rescue-f556-chromium .
@('FROM navgenome-rescue-f556-chromium','WORKDIR /app','ENV NODE_OPTIONS=--max-old-space-size=768','COPY . .') -join [char]10 | docker build --label org.navgenome.verification=rescue-2411-f556 -t navgenome-rescue-f556-test -f - .
docker run -d --name navgenome-rescue-f556-gates --label org.navgenome.verification=rescue-2411-f556 --cpus 2 --memory 1536m --pids-limit 160 --shm-size 256m navgenome-rescue-f556-test sh -ec 'node --version && npm --version && npm run verify:install && npm run verify:headless && npm run verify:browser'
docker wait navgenome-rescue-f556-gates
docker logs navgenome-rescue-f556-gates
```

The preliminary Linux locked-install check and the nine-check mission-fixture run used the dependency image and read-only inputs from the host. Both exited 0. The full gates above then ran on a copy of the frozen application and tests.

```powershell
docker run --name navgenome-rescue-f556-install --label org.navgenome.verification=rescue-2411-f556 --cpus 2 --memory 1g --pids-limit 128 --mount "type=bind,source=$PWD/scripts/verify-install.mjs,target=/app/scripts/verify-install.mjs,readonly" navgenome-rescue-f556-deps npm run verify:install
docker run --name navgenome-rescue-f556-fixtures --label org.navgenome.verification=rescue-2411-f556 --cpus 1 --memory 512m --pids-limit 64 --mount "type=bind,source=$PWD/src,target=/app/src,readonly" --mount "type=bind,source=$PWD/docs/fixtures,target=/app/docs/fixtures,readonly" navgenome-rescue-f556-deps npx --no-install vitest run src/tests/mission-fixtures.test.ts --maxWorkers=1
```

## Read-only production runtime

The release server ran as UID 1000 (`node`), with a read-only root filesystem, dropped capabilities and `no-new-privileges`. Docker assigned host address `127.0.0.1:50925`. A second Linux browser container reached the release assets at `http://127.0.0.1:4173/navgenome/` inside the server’s network namespace.

```powershell
docker build --target runtime --build-arg BASE=/navgenome/ --label org.navgenome.verification=rescue-2411-f556 -t navgenome-rescue-f556-runtime .
docker run -d --name navgenome-rescue-f556-runtime --label org.navgenome.verification=rescue-2411-f556 --read-only --cap-drop ALL --security-opt no-new-privileges=true --cpus 1 --memory 192m --pids-limit 64 -p 127.0.0.1::4173 navgenome-rescue-f556-runtime
docker port navgenome-rescue-f556-runtime 4173/tcp
docker exec navgenome-rescue-f556-runtime id -u
docker container inspect navgenome-rescue-f556-runtime --format '{{.HostConfig.ReadonlyRootfs}} {{.Config.User}} {{.HostConfig.SecurityOpt}}'
docker run -d --name navgenome-rescue-f556-release-browser --label org.navgenome.verification=rescue-2411-f556 --network container:navgenome-rescue-f556-runtime --cpus 2 --memory 1536m --pids-limit 160 --shm-size 256m -e NAVGENOME_BROWSER_URL=http://127.0.0.1:4173/navgenome/ -e PLAYWRIGHT_JSON_OUTPUT_FILE=/tmp/rescue-f556-results.json navgenome-rescue-f556-test node node_modules/@playwright/test/cli.js test --workers=1 --reporter=line,json
docker wait navgenome-rescue-f556-release-browser
```

All 21 release journeys passed in 66.820 seconds. The JSON reporter recorded zero unexpected, skipped or flaky cases. The browser drove the rescue field, completed three consecutive dwell inspections, transferred the medical kit, and retained campaign progress after reload. Power Outage replayed both battery designs against the same frozen scenario. The narrow-screen keyboard journey measured zero animation-frame requests during its paused and post-completion sampling windows.

| Linux Chromium evidence | Node CLI or browser replay |
| --- | --- |
| First Response download | Exact CLI replay. Beacon and completion both occurred on tick 278. |
| Power Outage with a light battery | CLI classified continuous roundoff. The largest difference was `4.65882976641296e-9` units in x, below `1e-7`. The relay event occurred at tick 507 and battery exhaustion at tick 810 in both runtimes. |
| Same scenario, extended battery | Successful retry. Both the failed and successful attempts replayed exactly inside Chromium. |
| Cancelled Practice download | Exact CLI replay of the recorded manual commands, including the cancellation boundary. |
| Supply Run imported from another runtime | Discrete events and outcome agreed. Maximum continuous drift was `2.0153760033281287e-5`, above the allowance. The browser reported a substantive mismatch. This fixture cannot serve as exact cross-engine evidence. |

## Resource accounting

Every task image and container carried `org.navgenome.verification=rescue-2411-f556`. The Docker driver used the shared desktop builder. Only the five inspected containers and four unused images listed below were removed. The release JSON was copied to a task-owned host temporary file for measurement extraction and then removed.

| Resource | Inspected IDs |
| --- | --- |
| Preliminary install and fixture containers | `7c8cacafb57f`, `e5bb9bd3722d` |
| Full gates, release browser and release server | `ea602293b5fa`, `e4ba3e1fd3ad`, `fbc8bb866e26` |
| Dependencies, Linux Chromium, integrated tests and release image | `14538fc2f296`, `660256eddaba`, `773336c937e3`, `a231fe917d56` |

```powershell
docker container inspect navgenome-rescue-f556-install --format '{{.Id}} {{index .Config.Labels "org.navgenome.verification"}} {{.State.Status}} {{.State.ExitCode}}'
docker container rm 7c8cacafb57f
docker container inspect navgenome-rescue-f556-fixtures --format '{{.Id}} {{index .Config.Labels "org.navgenome.verification"}} {{.State.Status}} {{.State.ExitCode}}'
docker container rm e5bb9bd3722d
docker container inspect navgenome-rescue-f556-gates navgenome-rescue-f556-release-browser navgenome-rescue-f556-runtime --format '{{.Id}} {{.Name}} {{index .Config.Labels "org.navgenome.verification"}} {{.State.Status}} {{.State.ExitCode}}'
docker image inspect navgenome-rescue-f556-test navgenome-rescue-f556-runtime navgenome-rescue-f556-chromium navgenome-rescue-f556-deps --format '{{.Id}} {{json .RepoTags}} {{index .Config.Labels "org.navgenome.verification"}}'
docker stop --timeout 3 fbc8bb866e26
docker container rm e4ba3e1fd3ad ea602293b5fa fbc8bb866e26
docker image rm --no-prune 773336c937e3 a231fe917d56 660256eddaba 14538fc2f296
docker container ls -aq --filter label=org.navgenome.verification=rescue-2411-f556
docker image ls -q --filter label=org.navgenome.verification=rescue-2411-f556
docker system df
```

The final label filters returned zero containers and zero images. All task containers used their own writable layer or explicit read-only inputs. These daemon-wide snapshots also include unrelated resources and builder cache.

| Daemon inventory | Before | After |
| --- | --- | --- |
| Images | 14 / 15.06 GB | 14 / 15.06 GB |
| Containers | 1 / 29.55 kB | 0 / 0 B |
| Local volumes | 4 / 761.3 MB | 4 / 16.8 MB |
| Shared build cache | 28.97 GB | 29.82 GB |
