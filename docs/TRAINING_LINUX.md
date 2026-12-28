# Mission training on Linux

> Historical verification record. Screenshots, navigation, dependencies and results reflect the revision tested. See the [current reproduction steps](../CONTRIBUTING.md#local-verification).

The development baseline was `5a8f6bf1dcbce89f52d1f1df81fba2bfe7707d26`. Linux checks ran on the local Docker Desktop 29.7.2 engine, platform `linux/amd64`, on November 24, 2026. The task used the label `org.navgenome.verification=missiontrain-2411-b7d9`.

The final source revision `01bba3f` passed the frozen install, the full headless gate (270 tests plus real CLIs), all 29 production-browser journeys and the same 29 journeys against a separate, read-only UID 1000 release server under `/navgenome/`.

## Measured training on independent runtimes

The focused Linux gate passed all 13 training tests, including deterministic work chunking, mid-episode cancellation, coverage of real survey and supply objectives, canonical task identity, bounded duplicate rejection and the two measured genetic runs. Native Windows and Linux selected the same champions, event sequences and work counts. The fixture includes both complete selection histories and the unsuccessful evaluation cases. [Training measurements](fixtures/mission-training-examples.json)

| Genetic seed | Initial generation best | Selected controller | Training successes | Evaluation successes | Measured / maximum ticks |
| --- | --- | --- | --- | --- | ---: |
| 42 | g1-r4 · 586.310 | g5-r7 · 5036.794 | 0/2 → 2/2 | 3/3 | 102493 / 110500 |
| 1 | g1-r5 · 149.562 | g3-r4 · 2832.813 | 0/2 → 1/2 | 1/3 | 107254 / 110500 |

The focused fixture used a one-CPU, 512 MiB container and read-only source mounts. The following PowerShell commands are standalone and assume the checkout as the current directory.

```powershell
docker build --target dependencies --label org.navgenome.verification=missiontrain-2411-b7d9 -t navgenome-train-b7d9-deps .
@('FROM navgenome-train-b7d9-deps','RUN npm exec playwright install -- --with-deps --only-shell chromium') -join [char]10 | docker build -f - --label org.navgenome.verification=missiontrain-2411-b7d9 -t navgenome-train-b7d9-chromium .
docker run --name navgenome-train-b7d9-fixtures --label org.navgenome.verification=missiontrain-2411-b7d9 --cpus 1 --memory 512m --pids-limit 64 --mount "type=bind,source=$PWD/src,target=/app/src,readonly" --mount "type=bind,source=$PWD/docs/fixtures,target=/app/docs/fixtures,readonly" navgenome-train-b7d9-deps node node_modules/vitest/vitest.mjs run src/tests/mission-training.test.ts --maxWorkers=1
```

## Earlier integrated checks

The first install, browser and production image builds used `33bed1f9c842412b48f22fcd56ee11c3374e8739`. The headless and release-browser test image used `210fe70bb568a642c9ebad3bbf1871e952c821e6`, which updated the expected v3 Transfer measurements and their documentation. Both revisions have the same application, workers and browser tests. The environment was Debian Bookworm on Linux x64, Node 24.21.0, npm 11.19.0, V8 13.6.233.17-node.53, Playwright 1.65.1 and native Google Chrome for Testing 159.0.8154.6.

| Gate | Observed result |
| --- | --- |
| `npm run verify:install` | Frozen lock SHA-256 `f64126c2dcc1f0aed28bff10d922fe63e6864583c89056939b84ba0a37ff5c77`. |
| `npm run verify:headless` | 268 tests in 24 files passed, then TypeScript, production bundling, benchmark verification, battery-limited robust training and CLI checks passed. Repeated benchmark SHA-256 `eec97a4fd6596fd36975dac6e0857a00696681c312c1cb76ca9bd09267860fc7`. |
| Mission and training CLIs | Eight measured campaign cases had exact replay and byte-identical retries. Recommended Supply Run and Power Outage traces had exact same-runtime comparison. Training seed 1 reproduced the selection history, 107254 ticks, failed-case replay and trained deployment. |
| `npm run verify:browser` | All 28 production journeys passed with one Chromium worker in 1.5 minutes. Includes the narrow keyboard journey, training and evaluation, failure inspection, deployment, downloaded evidence, worker interruption and recovery, workshop, campaign, Evolution and Transfer. |

```powershell
@('FROM navgenome-train-b7d9-chromium','WORKDIR /app','ENV NODE_OPTIONS=--max-old-space-size=768','COPY . .') -join [char]10 | docker build --label org.navgenome.verification=missiontrain-2411-b7d9 -t navgenome-train-b7d9-test -f - .
docker run -d --name navgenome-train-b7d9-gates --label org.navgenome.verification=missiontrain-2411-b7d9 --cpus 2 --memory 1536m --pids-limit 160 --shm-size 256m navgenome-train-b7d9-test sh -ec 'node --version && npm --version && npm run verify:install && npm run verify:browser'
@('FROM navgenome-train-b7d9-chromium','WORKDIR /app','ENV NODE_OPTIONS=--max-old-space-size=768','COPY . .') -join [char]10 | docker build --label org.navgenome.verification=missiontrain-2411-b7d9 -t navgenome-train-b7d9-final -f - .
docker run -d --name navgenome-train-b7d9-headless --label org.navgenome.verification=missiontrain-2411-b7d9 --cpus 2 --memory 1280m --pids-limit 120 navgenome-train-b7d9-final npm run verify:headless
```

## First read-only production release

The separate production server ran as user `node`, UID 1000, with a read-only filesystem, all Linux capabilities dropped and no-new-privileges enabled. Docker allocated `127.0.0.1:54971` on the host. Requests to the release prefix, entry script `index-DObP6GUv.js` and training worker `MissionTrainingWorker-B65_TPHD.js` returned HTTP 200. The worker response had JavaScript content type and 55,220 characters. Chromium shared the server's network namespace and reached it at `http://127.0.0.1:4173/navgenome/`.

```powershell
docker build --target runtime --build-arg BASE=/navgenome/ --label org.navgenome.verification=missiontrain-2411-b7d9 -t navgenome-train-b7d9-runtime .
docker run -d --name navgenome-train-b7d9-runtime --label org.navgenome.verification=missiontrain-2411-b7d9 --read-only --cap-drop ALL --security-opt no-new-privileges=true --cpus 1 --memory 192m --pids-limit 64 -p 127.0.0.1::4173 navgenome-train-b7d9-runtime
docker port navgenome-train-b7d9-runtime 4173/tcp
docker exec navgenome-train-b7d9-runtime id -u
docker container inspect navgenome-train-b7d9-runtime --format '{{.HostConfig.ReadonlyRootfs}} {{.Config.User}} {{.HostConfig.SecurityOpt}} {{.HostConfig.CapDrop}}'
docker run -d --name navgenome-train-b7d9-release-browser --label org.navgenome.verification=missiontrain-2411-b7d9 --network container:navgenome-train-b7d9-runtime --cpus 2 --memory 1536m --pids-limit 160 --shm-size 256m -e NAVGENOME_BROWSER_URL=http://127.0.0.1:4173/navgenome/ -e PLAYWRIGHT_JSON_OUTPUT_FILE=/tmp/train-b7d9-results.json navgenome-train-b7d9-final node node_modules/@playwright/test/cli.js test --workers=1 --reporter=line,json
```

All 28 release cases passed in 94.34 seconds with zero skips, retries or unexpected errors. The release browser downloaded and checked curved diagnostic traces against the real CLI. An independent run bundled the original v2 checkout and executed its identical code in Node and Chromium, comparing observations, wheel commands, physics and events. Chrome reported V8 15.9.128.1 through the DevTools protocol.

| Assignment | v2 first difference outside `1e-7` | v2 maximum terminal difference | v3 first continuous difference | v3 maximum trajectory difference | v3 terminal difference |
| --- | --- | ---: | --- | ---: | ---: |
| Supply Run | Tick 104, linear velocity | 2.0153760033281287e-5 | Tick 40, observed goal bearing | 6.394884621840902e-14 | 0 |
| Power Outage, extended battery | Tick 802, linear velocity | 3.153524460230983e-6 | Tick 558, linear velocity | 4.263256414560601e-14 | 0 |

Both v2 cases had matching discrete events and a substantive continuous mismatch. Both v3 trajectories qualified for the existing continuous roundoff allowance. Their discrete events and terminal measurements matched exactly. The full-trace CLI returned 1 in strict mode and 0 with `--allow-roundoff` for each v3 case. Locally mutating a pre-action bearing by 0.001 reclassified the trace as a mismatch at exactly tick 11.

```powershell
$archivePath=[IO.Path]::Combine([IO.Path]::GetTempPath(),'navgenome-train-b7d9-v2.tar'); if (Test-Path -LiteralPath $archivePath) { throw 'Task archive already exists' }; git archive --format=tar 5a8f6bf1dcbce89f52d1f1df81fba2bfe7707d26 src --output=$archivePath
$archivePath=[IO.Path]::Combine([IO.Path]::GetTempPath(),'navgenome-train-b7d9-v2.tar'); docker run -d --name navgenome-train-b7d9-v2 --label org.navgenome.verification=missiontrain-2411-b7d9 --cpus 1 --memory 768m --pids-limit 120 --shm-size 128m --mount "type=bind,source=$archivePath,target=/tmp/original-source.tar,readonly" navgenome-train-b7d9-final sh -ec 'mkdir /tmp/original && tar xf /tmp/original-source.tar -C /tmp/original && node --import tsx scripts/measure-curved-replay.mjs --source /tmp/original'
docker logs navgenome-train-b7d9-v2
```

## Cross-runtime training verification

All three gates ran again on `9db4c20523c3e56528082d29b5c8789478f9e59c` after training evidence gained additional input validation and cross-runtime reproduction diagnostics. The frozen install retained the same lock hash. All 270 unit and integration tests across 24 files passed. The real headless commands reproduced the same benchmark hash, eight measured campaign cases, training champion, failed evaluation and work counts.

The production browser gate passed 28/28 in 1.5 minutes. The intermediate release runtime bound `127.0.0.1:55323` on the host and ran as UID 1000 with the same read-only, no-new-privileges and cap-drop settings. HTTP requests to `/navgenome/`, `/navgenome/assets/index-CSxDEAi6.js` and `/navgenome/assets/MissionTrainingWorker-BlqQE7OO.js` returned status 200 and bodies of 633, 492409 and 55741 bytes respectively. All 28 release cases passed in 1.8 minutes.

Regenerating the population in Node from the browser export's seeds produced 3 different weights for initial winner `g1-r5` (maximum difference `1.1102230246251565e-16`) and 4 for champion `g3-r4` (`5.551115123125783e-17`). The strict genome identity check classified the experiment as a mismatch and the CLI exited 1 even with `--allow-roundoff`. Events, selection IDs and work counts agreed. Replaying the failed evaluation with the **exported weights** reproduced its discrete outcome and passed the configured replay check.

```powershell
@('FROM navgenome-train-b7d9-chromium','WORKDIR /app','ENV NODE_OPTIONS=--max-old-space-size=768','COPY . .') -join [char]10 | docker build --label org.navgenome.verification=missiontrain-2411-b7d9 -t navgenome-train-b7d9-verified -f - .
docker run -d --name navgenome-train-b7d9-verified-gates --label org.navgenome.verification=missiontrain-2411-b7d9 --cpus 2 --memory 1536m --pids-limit 160 --shm-size 256m navgenome-train-b7d9-verified sh -ec 'node --version && npm --version && npm run verify:install && npm run verify:headless && npm run verify:browser'
docker build --target runtime --build-arg BASE=/navgenome/ --label org.navgenome.verification=missiontrain-2411-b7d9 -t navgenome-train-b7d9-verified-runtime .
docker run -d --name navgenome-train-b7d9-final-server --label org.navgenome.verification=missiontrain-2411-b7d9 --read-only --cap-drop ALL --security-opt no-new-privileges=true --cpus 1 --memory 192m --pids-limit 64 -p 127.0.0.1::4173 navgenome-train-b7d9-verified-runtime
docker container inspect navgenome-train-b7d9-final-server --format '{{.Config.User}} {{.HostConfig.ReadonlyRootfs}} {{json .HostConfig.CapDrop}} {{.HostConfig.SecurityOpt}} {{json .NetworkSettings.Ports}}'
docker exec navgenome-train-b7d9-final-server id -u
docker exec navgenome-train-b7d9-final-server node -e "(async()=>{for(const p of ['/navgenome/','/navgenome/assets/index-CSxDEAi6.js','/navgenome/assets/MissionTrainingWorker-BlqQE7OO.js']){const r=await fetch('http://127.0.0.1:4173'+p);console.log(p,r.status,r.headers.get('content-type'),(await r.arrayBuffer()).byteLength)}})()"
docker run -d --name navgenome-train-b7d9-final-browser --label org.navgenome.verification=missiontrain-2411-b7d9 --network container:navgenome-train-b7d9-final-server --cpus 2 --memory 1536m --pids-limit 160 --shm-size 256m -e NAVGENOME_BROWSER_URL=http://127.0.0.1:4173/navgenome/ -e PLAYWRIGHT_JSON_OUTPUT_FILE=/tmp/train-b7d9-final.json navgenome-train-b7d9-verified node node_modules/@playwright/test/cli.js test --workers=1 --reporter=line,json
```

## Final revision and quota-recovery journey

Revision `01bba3fcf3f052f980e2b647cc78fc9587ddcccb` preserved the record of previously inspected evaluation layouts in memory across a Garage visit when browser quota prevented saving. The return journey reran two training generations and kept the reused evaluation labeled exploratory. The frozen install and full headless gate passed again with 270 tests in 24 files. The benchmark hash, eight campaign cases and training CLI measurements matched the previous run.

The final image served `/navgenome/` on host loopback port 55554. The server ran as UID 1000 with read-only root, dropped capabilities and no-new-privileges. The release home page, entry script and training worker returned HTTP 200 and 633, 492401 and 55741 bytes respectively.

The final browser gate passed 29/29 in 1.7 minutes. The read-only release passed 29/29 in 96.994 seconds with zero flaky, skipped or unexpected tests. Both curved releases again had exact terminal measurements and the trajectory differences in the table above.

```powershell
@('FROM navgenome-train-b7d9-chromium','WORKDIR /app','ENV NODE_OPTIONS=--max-old-space-size=768','COPY . .') -join [char]10 | docker build --label org.navgenome.verification=missiontrain-2411-b7d9 -t navgenome-train-b7d9-current -f - .
docker run -d --name navgenome-train-b7d9-current-headless --label org.navgenome.verification=missiontrain-2411-b7d9 --cpus 2 --memory 1280m --pids-limit 120 navgenome-train-b7d9-current sh -ec 'npm run verify:install && npm run verify:headless'
docker run -d --name navgenome-train-b7d9-current-browser --label org.navgenome.verification=missiontrain-2411-b7d9 --cpus 2 --memory 1536m --pids-limit 160 --shm-size 256m navgenome-train-b7d9-current npm run verify:browser
docker build --target runtime --build-arg BASE=/navgenome/ --label org.navgenome.verification=missiontrain-2411-b7d9 -t navgenome-train-b7d9-current-runtime .
docker run -d --name navgenome-train-b7d9-current-server --label org.navgenome.verification=missiontrain-2411-b7d9 --read-only --cap-drop ALL --security-opt no-new-privileges=true --cpus 1 --memory 192m --pids-limit 64 -p 127.0.0.1::4173 navgenome-train-b7d9-current-runtime
docker container inspect navgenome-train-b7d9-current-server --format '{{.Config.User}} {{.HostConfig.ReadonlyRootfs}} {{.HostConfig.CapDrop}} {{.HostConfig.SecurityOpt}} {{json .NetworkSettings.Ports}}'
docker exec navgenome-train-b7d9-current-server id -u
docker exec navgenome-train-b7d9-current-server node -e "(async()=>{for(const p of ['/navgenome/','/navgenome/assets/index-Kuk6YutL.js','/navgenome/assets/MissionTrainingWorker-BlqQE7OO.js']){const r=await fetch('http://127.0.0.1:4173'+p);console.log(p,r.status,r.headers.get('content-type'),(await r.arrayBuffer()).byteLength)}})()"
docker run -d --name navgenome-train-b7d9-current-release --label org.navgenome.verification=missiontrain-2411-b7d9 --network container:navgenome-train-b7d9-current-server --cpus 2 --memory 1536m --pids-limit 160 --shm-size 256m -e NAVGENOME_BROWSER_URL=http://127.0.0.1:4173/navgenome/ -e PLAYWRIGHT_JSON_OUTPUT_FILE=/tmp/train-b7d9-current.json navgenome-train-b7d9-current node node_modules/@playwright/test/cli.js test --workers=1 --reporter=line,json
```

## Resource ledger

Each inspected container and image carried `org.navgenome.verification=missiontrain-2411-b7d9`. Each image had one task-specific tag. Browser checks ran sequentially with a single Chromium worker. Each worker used its own temporary output directory or container writable layer. Temporary host files comprised the historical source archive and release measurement JSON.

| Use | Container IDs | Image IDs |
| --- | --- | --- |
| Dependency install, Chromium build and mounted unit fixture | `7845df0dd2ad` | `b68be5654014`, `04d5c22f1ed9` |
| First merged run, Transfer retest, release and v2 reproduction | `65b2544f550a`, `20c067fa8bbd`, `0ea1f5adb69d`, `b9daa7feb616`, `7d06d413eed2` | `1ce5d9a5a194`, `21c270b55a13`, `9612df287a72` |
| Strict genome verification, gates and release | `87500eb0f7da`, `955a53d76d88`, `acf841e69c10` | `75a5f5f94700`, `9546932a2d96` |
| Quota-recovery fix, gates and release | `50d40e2b8360`, `342ffdecc6d5`, `1bb03c83e773`, `b0bebc0c5ec5` | `860e6ee2cced`, `47770b8e5c74` |

Scope was checked by name, container status, full tag list and verification label before removal. The desktop builder uses shared cache. Only inspected resources used by this task were removed.

```powershell
docker container ls -a --filter label=org.navgenome.verification=missiontrain-2411-b7d9 --format '{{.ID}} {{.Names}} {{.Status}}'
docker image ls --filter label=org.navgenome.verification=missiontrain-2411-b7d9 --format '{{.ID}} {{.Repository}}:{{.Tag}}'
docker container inspect navgenome-train-b7d9-current-headless navgenome-train-b7d9-current-server navgenome-train-b7d9-current-browser navgenome-train-b7d9-current-release --format '{{.Id}} {{.Name}} {{index .Config.Labels "org.navgenome.verification"}} {{.State.Status}} {{.State.ExitCode}}'
docker image inspect navgenome-train-b7d9-current navgenome-train-b7d9-current-runtime --format '{{.Id}} {{json .RepoTags}} {{index .Config.Labels "org.navgenome.verification"}}'
docker container rm 7845df0dd2ad
docker stop --timeout 3 0ea1f5adb69d
docker stop --timeout 3 955a53d76d88
docker container rm 65b2544f550a 20c067fa8bbd b9daa7feb616 0ea1f5adb69d 7d06d413eed2 87500eb0f7da acf841e69c10 955a53d76d88
docker image rm --no-prune 1ce5d9a5a194 21c270b55a13 9612df287a72 75a5f5f94700 9546932a2d96
docker stop --timeout 3 1bb03c83e773
docker container rm 50d40e2b8360 342ffdecc6d5 b0bebc0c5ec5 1bb03c83e773
docker image rm --no-prune 860e6ee2cced 47770b8e5c74 04d5c22f1ed9 b68be5654014
docker container ls -aq --filter label=org.navgenome.verification=missiontrain-2411-b7d9
docker image ls -q --filter label=org.navgenome.verification=missiontrain-2411-b7d9
docker system df
```

The final label queries returned zero containers and zero images. The task removed thirteen inspected containers, nine inspected images and three task-owned host temporary files. The shared daemon inventory includes concurrently used resources. The task did not operate on volumes, build caches or the unrelated running container.

| Shared daemon inventory | Before | After |
| --- | --- | --- |
| Images | 14 / 15.06 GB | 14 / 15.06 GB |
| Containers | 0 | 1 / 596.5 MB |
| Local volumes | 4 / 16.8 MB | 5 / 21.95 MB |
| Shared build cache | 29.82 GB | 30.69 GB |
