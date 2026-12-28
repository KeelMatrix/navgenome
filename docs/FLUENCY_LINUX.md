# Linux playback and persistence verification

> Historical verification record. Screenshots, navigation, dependencies and results reflect the revision tested. See the [current reproduction steps](../CONTRIBUTING.md#local-verification).

Verification on November 24, 2026 used source `5469d40d1af3611a75ceac2abecd05bb94c58a30`. The suite ran against a Git archive so that edits in the Windows checkout could not change an in-flight test. The Chromium job uses the Linux browser distributed for the repository's pinned Playwright dependency. The second browser job targets the packaged application at `/navgenome/`.

Docker Engine 29.7.2 ran Debian 12.15 on linux/amd64, Node v24.21.0, npm 11.19.0, V8 13.6.233.17-node.53 and Linux Chromium headless shell 159.0.8154.6. Frozen installation preserved the archived lockfile SHA-256 `47c9e68c4b2cfd03d830ae289b759c35f01d2f298f3cfa3584e3a7179116a5f1`. The Windows checkout contains 2,691 CRLF line endings and has SHA-256 `f64126c2dcc1f0aed28bff10d922fe63e6864583c89056939b84ba0a37ff5c77`. Normalizing the checkout's line endings reproduced the archived file byte for byte.

## Headless results

`npm run verify:install` and `npm run verify:headless` exited 0 in 86.1 seconds combined. All 315 tests in 30 files passed. TypeScript and the Vite production build passed. Eight mission fixtures reproduced exactly with byte-identical retries. Training seed 1 improved from 149.56226685952032 to 2832.81311297446 in 107254 ticks. The gate independently replayed serialized controllers, regenerated training, checked a personal collection and regenerated the seeded Academy mutation. The repeated reference benchmark SHA-256 was `eec97a4fd6596fd36975dac6e0857a00696681c312c1cb76ca9bd09267860fc7`.

## Production runtime

`npm run verify:browser` built production assets under the non-root base and passed 43/43 journeys in 2.7 minutes using one Linux browser worker. The complete build-and-test container exited 0 after 212.8 seconds. Coverage included accelerated/normal observation, paused and finished idle scheduling, draft edits, departure, late writes, quota recovery, archived replay, competing tabs, narrow keyboard operation, module-worker recovery and the benchmark notebook.

The release server ran as user `node`, UID 1000, with a read-only root filesystem, all capabilities dropped and no-new-privileges. Docker selected `127.0.0.1:50923` for its host port. The index returned HTTP 200 with 633 bytes of HTML. The app bundle (577712 bytes), Academy (22665 bytes), TrainingWorker (23528 bytes), MissionTrainingWorker (55735 bytes) and BenchmarkWorker (33284 bytes) each returned HTTP 200 as JavaScript.

A separate Chromium process ran the same 43 journeys against that server. Its Playwright JSON recorded 43 expected, zero skipped, zero unexpected, zero flaky and zero top-level errors in 203.247 seconds. The release container also ran the real CLIs against files downloaded from that browser.

| Chromium export recomputed in Linux Node | Measured result |
| --- | --- |
| Failed evaluation case 1 with the saved champion's weights | Failed again with the same discrete outcome and events. Maximum continuous drift was `2.6261659513693303e-11`. The opt-in roundoff CLI exited 0. |
| Full genetic run, independently regenerated | The initial winner `g1-r5` differed in three weights by up to `1.1102230246251565e-16`. The selected champion `g3-r4` differed in four by up to `5.551115123125783e-17`. The counts matched at 40 candidates, 85 episodes and 107254 ticks. Strict genome identity produced a mismatch and CLI exit 1 even with opt-in roundoff. |
| Three mutation-lesson runs with their serialized weights | Each was within roundoff. Maximum continuous drifts in initial/parent/offspring order were `1.1368683772161603e-13`, `1.0500116331968457e-9` and `1.0606981959426776e-10`. Independent regeneration of the seeded mutation from its parent matched every offspring weight exactly. |

## Reproduction on Docker Desktop

These are PowerShell commands from the checkout. The dependency and Chromium image tags are private to this verification run. The browser container shares the release server's network namespace and reaches it over loopback.

```powershell
New-Item -ItemType Directory -Path .local/fluency-f29d-linux/source
git archive --format=tar --output=.local/fluency-f29d-linux/frozen.tar 5469d40
tar -xf .local/fluency-f29d-linux/frozen.tar -C .local/fluency-f29d-linux/source
docker build --target dependencies --label org.navgenome.verification=fluency-f29d -t navgenome-fluency-f29d-deps .
@('FROM navgenome-fluency-f29d-deps','RUN npm exec playwright install -- --with-deps --only-shell chromium') -join [char]10 | docker build -f - --label org.navgenome.verification=fluency-f29d -t navgenome-fluency-f29d-chromium .
@('FROM navgenome-fluency-f29d-chromium','WORKDIR /app','ENV NODE_OPTIONS=--max-old-space-size=768','COPY . .') -join [char]10 | docker build --label org.navgenome.verification=fluency-f29d -t navgenome-fluency-f29d-suite -f - .local/fluency-f29d-linux/source
docker run -d --name navgenome-fluency-f29d-headless --label org.navgenome.verification=fluency-f29d --cpus 2 --memory 1280m --pids-limit 120 navgenome-fluency-f29d-suite sh -ec 'node --version && npm --version && node -p process.versions.v8 && cat /etc/debian_version && npm run verify:install && npm run verify:headless'
docker run -d --name navgenome-fluency-f29d-browser --label org.navgenome.verification=fluency-f29d --cpus 2 --memory 1536m --pids-limit 160 --shm-size 256m navgenome-fluency-f29d-suite npm run verify:browser
docker build --target runtime --build-arg BASE=/navgenome/ --label org.navgenome.verification=fluency-f29d -t navgenome-fluency-f29d-runtime .local/fluency-f29d-linux/source
docker run -d --name navgenome-fluency-f29d-server --label org.navgenome.verification=fluency-f29d --read-only --cap-drop ALL --security-opt no-new-privileges=true --cpus 1 --memory 192m --pids-limit 64 -p 127.0.0.1::4173 navgenome-fluency-f29d-runtime
docker run -d --name navgenome-fluency-f29d-release-browser --label org.navgenome.verification=fluency-f29d --network container:navgenome-fluency-f29d-server --cpus 2 --memory 1536m --pids-limit 160 --shm-size 256m -e NAVGENOME_BROWSER_URL=http://127.0.0.1:4173/navgenome/ -e NAVGENOME_BROWSER_OUTPUT=/tmp/fluency-release-results -e PLAYWRIGHT_JSON_OUTPUT_FILE=/tmp/fluency-release.json navgenome-fluency-f29d-suite sh -ec 'node node_modules/@playwright/test/cli.js test --workers=1 --reporter=line,json && node --import tsx scripts/mission-train.ts replay /tmp/fluency-release-results/*/trained.json --group evaluation --case 1 --allow-roundoff > /tmp/serialized.json && node --import tsx scripts/academy.ts verify /tmp/fluency-release-results/*/browser-mutation.json --allow-roundoff --regenerate-mutation > /tmp/mutation.json && { code=0; node --import tsx scripts/mission-train.ts verify /tmp/fluency-release-results/*/trained.json --allow-roundoff > /tmp/regenerated.json || code=$?; echo "$code" > /tmp/regenerated-exit.txt; test "$code" -le 1; }'
docker exec navgenome-fluency-f29d-server id -u
docker port navgenome-fluency-f29d-server 4173/tcp
docker container inspect navgenome-fluency-f29d-server --format '{{.HostConfig.ReadonlyRootfs}} {{.Config.User}} {{.HostConfig.SecurityOpt}} {{.HostConfig.CapDrop}}'
```

## Cleanup

Every job, test image and release image carried `org.navgenome.verification=fluency-f29d`. Inspection established that each image had only its task tag. The suite used the installed Docker builder. Shared cache and volumes were left with their owners.

| Resource | Exact task IDs removed |
| --- | --- |
| Containers for install/headless, browser gate, packaged server and release browser | `a0c08b690f82`, `c3a88c0080db`, `466cd8660a8a`, `c8ed908e6035` |
| Dependency, Chromium, frozen suite and packaged runtime images | `17109ec9362a`, `b13ff20fef8a`, `a62ca7fd1a34`, `69a7adf937c5` |

After the three jobs exited 0, cleanup stopped the inspected task server and removed the four containers. An ancestor query returned zero container users for the four images. Image removal used `--no-prune`. Final label queries returned zero task containers and zero task images. The initial shared daemon inventory was 14 images, zero containers, six volumes and 285 cache entries. Final global counts were 17 images, four containers (two running), seven volumes and 268 cache entries. Cleanup touched only the labelled task IDs. The checked local directory `.local/fluency-f29d-linux` containing the source archive and result copies was removed.

```powershell
docker container inspect c8ed908e6035 466cd8660a8a c3a88c0080db a0c08b690f82 --format '{{.Id}} {{.Name}} {{index .Config.Labels "org.navgenome.verification"}} {{.State.Status}} {{.State.ExitCode}}'
docker image inspect 69a7adf937c5 a62ca7fd1a34 b13ff20fef8a 17109ec9362a --format '{{.Id}} {{json .RepoTags}} {{index .Config.Labels "org.navgenome.verification"}}'
docker stop 466cd8660a8a
docker container rm c8ed908e6035 466cd8660a8a c3a88c0080db a0c08b690f82
docker container ls -a --filter ancestor=69a7adf937c5 --filter ancestor=a62ca7fd1a34 --filter ancestor=b13ff20fef8a --filter ancestor=17109ec9362a --format '{{.ID}} {{.Image}}'
docker image rm --no-prune 69a7adf937c5 a62ca7fd1a34 b13ff20fef8a 17109ec9362a
docker container ls -aq --filter label=org.navgenome.verification=fluency-f29d
docker image ls -q --filter label=org.navgenome.verification=fluency-f29d
docker system df
```
