# Garage verification on Linux

> Historical verification record. Screenshots, navigation, dependencies and results reflect the revision tested. See the [current reproduction steps](../CONTRIBUTING.md#local-verification).

Docker Desktop Engine 29.7.2 ran the application locally on Linux x64 (Debian Bookworm), using Node 24.21.0 and V8 13.6.233.17-node.53. The runtime source matches `2139f28`. Playwright 1.65.1 used its installed Linux Chromium headless shell 159.0.8154.6 (revision 1255). Native macOS execution was not run.

## Frozen install, headless tests and CLI

A fresh `verify:install` inside the capped Linux container installed 111 packages and left the lockfile SHA-256 at `47c9e68c4b2cfd03d830ae289b759c35f01d2f298f3cfa3584e3a7179116a5f1`. The container ran `verify:headless`, including type checks, the Vite production build and 181 tests in 14 files. Both invocations of the two-layout benchmark produced SHA-256 `d3b63b1f878cd581f787788717f8de7dc01c84ad7450b9e112b1ec8004ea8ee7`; independent CLI replay matched exactly.

The 0.1 EU fixture completed 16 training and assessment episodes in 81 physics steps, then wrote a portable controller. Its subsequent one-layout benchmark depleted all three batteries before the 60-step limit. The champion took five steps, reactive took four, and random took seven. Exact replay produced zero differences. Benchmark integrity was `97cf51e535278f2faa2bdea425a4c18141ed74758a414fd02084a4418f9936ff`.

The following PowerShell commands record this run's names and resource limits. Run from the checkout. Use fresh names and a new label for another verification.

```powershell
docker system df
docker build --target dependencies --label org.navgenome.verification=n1-978560e353 -t navgenome-n1-978560e353-deps .
docker build --target source --label org.navgenome.verification=n1-978560e353 -t navgenome-n1-978560e353-source-final .
docker create --name navgenome-n1-978560e353-headless-final --label org.navgenome.verification=n1-978560e353 --cpus 2 --memory 1g --pids-limit 128 navgenome-n1-978560e353-source-final sh -ec 'npm run verify:install && npm run verify:headless'
docker start navgenome-n1-978560e353-headless-final
docker logs navgenome-n1-978560e353-headless-final
```

## Static runtime and native browser

The release server ran as UID 1000 on a read-only filesystem. Host access was bound to `127.0.0.1:63261`. The browser connected to `/navgenome/` from a separate task-owned container sharing the release server’s network namespace. The tests loaded the bundled example and workers, drove both Garage modes, persisted blueprints, checked Lab handoff, and replayed benchmark evidence through the production bundle.

```powershell
docker build --target runtime --build-arg BASE=/navgenome/ --label org.navgenome.verification=n1-978560e353 -t navgenome-n1-978560e353-runtime-final .
docker run -d --name navgenome-n1-978560e353-runtime-final --label org.navgenome.verification=n1-978560e353 --read-only --cap-drop ALL --security-opt no-new-privileges=true --cpus 1 --memory 192m --pids-limit 64 -p 127.0.0.1::4173 navgenome-n1-978560e353-runtime-final
docker port navgenome-n1-978560e353-runtime-final 4173/tcp
docker exec navgenome-n1-978560e353-runtime-final id -u
@('FROM navgenome-n1-978560e353-deps','RUN npm exec playwright install -- --with-deps --only-shell chromium') -join [char]10 | docker build -f - --label org.navgenome.verification=n1-978560e353 -t navgenome-n1-978560e353-chromium .
@('FROM navgenome-n1-978560e353-chromium','WORKDIR /app','COPY . .') -join [char]10 | docker build -f - --label org.navgenome.verification=n1-978560e353 -t navgenome-n1-978560e353-browser-final .
docker run -d --name navgenome-n1-978560e353-playwright-final --label org.navgenome.verification=n1-978560e353 --network container:navgenome-n1-978560e353-runtime-final --cpus 2 --memory 1536m --pids-limit 160 --shm-size 256m -e NAVGENOME_BROWSER_URL=http://127.0.0.1:4173/navgenome/ navgenome-n1-978560e353-browser-final sh -ec 'node --version && node node_modules/@playwright/test/cli.js --version && node node_modules/@playwright/test/cli.js test --workers=1'
docker logs navgenome-n1-978560e353-playwright-final
```

An initial build passed 179 headless tests. Its browser run passed 13 of 14 because it preceded the updated Garage-to-Transfer fallback. The integrated build passed all 14 original browser scenarios.


After the compact-versus-wide regression was added, the updated browser spec was copied into the stopped test container. All **15 scenarios passed in 25.6 s** against the same release assets. Under identical forward commands, the compact robot cleared the opening and the wide robot accumulated contact steps there, continued drawing power, and stopped scheduling frames at battery exhaustion. The browser/CLI comparison fixture reported maximum continuous drift of `3.3491005524410866e-9`. The largest supported benchmark fixture took 52.4 ms to plan and 72.0 ms from import to status on this run.

```powershell
docker cp browser/garage.spec.ts navgenome-n1-978560e353-playwright-final:/app/browser/garage.spec.ts
docker start navgenome-n1-978560e353-playwright-final
docker logs navgenome-n1-978560e353-playwright-final
```

The final speed assertion in browser-test revision `4033035` waits for the complete Speed field. The full Linux suite passed again, **15/15 in 32.0 s**, with the JSON reporter capturing the driving measurements below. Rebuilding the non-root runtime produced the same image ID. The recheck used loopback port 64268.

| Robot and sample | Simulated seconds | Distance (units) | Contact steps | Energy remaining (EU) |
| --- | ---: | ---: | ---: | ---: |
| Compact after driving forward | 1.80 | 144 | 0 | 13.96 |
| Wide after driving forward | 1.78 | 84 | 44 | 14.00 |
| Wide at battery exhaustion | 8.03 | 84 | 419 | 0 |

The compact and wide robots received the same forward input. The intermediate readings were sampled one fixed step apart. The wide robot remained blocked while commanded motor effort consumed energy. The browser test also checked that no animation frames were scheduled after completion.

```powershell
docker build --target runtime --build-arg BASE=/navgenome/ --label org.navgenome.verification=n1-978560e353 -t navgenome-n1-978560e353-runtime-recheck .
@('FROM navgenome-n1-978560e353-chromium','WORKDIR /app','COPY . .') -join [char]10 | docker build -f - --label org.navgenome.verification=n1-978560e353 -t navgenome-n1-978560e353-browser-recheck .
docker run -d --name navgenome-n1-978560e353-runtime-recheck --label org.navgenome.verification=n1-978560e353 --read-only --cap-drop ALL --security-opt no-new-privileges=true --cpus 1 --memory 192m --pids-limit 64 -p 127.0.0.1::4173 navgenome-n1-978560e353-runtime-recheck
docker run -d --name navgenome-n1-978560e353-playwright-recheck --label org.navgenome.verification=n1-978560e353 --network container:navgenome-n1-978560e353-runtime-recheck --cpus 2 --memory 1536m --pids-limit 160 --shm-size 256m -e NAVGENOME_BROWSER_URL=http://127.0.0.1:4173/navgenome/ navgenome-n1-978560e353-browser-recheck node node_modules/@playwright/test/cli.js test --workers=1 --reporter=line,json
docker wait navgenome-n1-978560e353-playwright-recheck
```

## Scoped resource inventory

All entries below carried `org.navgenome.verification=n1-978560e353`. Each ID was inspected before removal.

| Stage | Containers | Images |
| --- | --- | --- |
| Locked dependencies / Chromium installation | — | `50800e804266`, `04b3a9833e6e` |
| Initial headless / runtime / browser | `9e96a40c3886`, `6b54c2e9b4bb`, `730dc345bb40` | `146eb45dbb10`, `2d129e092eb5`, `06164d4945a0` |
| Final headless / runtime / browser | `4629149682c5`, `62b692514a56`, `9f4cd75cb137` | `702a157911ba`, `58b0d509f6ba`, `4888aa74be71` |
| Final speed-assertion recheck (runtime / browser) | `f5635f8d1a58`, `67006c70f4ef` | `58b0d509f6ba`, `f12ff9107ba4` |

## Cleanup outcome

The daemon returned no task-labeled containers or images after removal of the eight containers and nine distinct image IDs above. Three images were recreated from the existing layers for the final speed-assertion check and removed again. The following commands targeted the inspected IDs from this run. Image removal used `--no-prune`. Shared builder cache and volumes were left in place.

```powershell
docker inspect 730dc345bb40 9e96a40c3886 6b54c2e9b4bb
docker image inspect 06164d4945a0 2d129e092eb5 146eb45dbb10
docker stop --timeout 3 6b54c2e9b4bb
docker container rm 730dc345bb40 9e96a40c3886 6b54c2e9b4bb
docker image rm --no-prune 06164d4945a0 2d129e092eb5 146eb45dbb10
docker inspect 9f4cd75cb137 4629149682c5 62b692514a56
docker image inspect 4888aa74be71 58b0d509f6ba 702a157911ba 04b3a9833e6e 50800e804266
docker stop --timeout 3 62b692514a56
docker container rm 9f4cd75cb137 4629149682c5 62b692514a56
docker image rm --no-prune 4888aa74be71 58b0d509f6ba 702a157911ba 04b3a9833e6e 50800e804266
docker inspect 67006c70f4ef f5635f8d1a58
docker image inspect f12ff9107ba4 58b0d509f6ba 04b3a9833e6e 50800e804266
docker stop --timeout 3 f5635f8d1a58
docker container rm 67006c70f4ef f5635f8d1a58
docker image rm --no-prune f12ff9107ba4 58b0d509f6ba 04b3a9833e6e 50800e804266
docker container ls -aq --filter label=org.navgenome.verification=n1-978560e353
docker image ls -q --filter label=org.navgenome.verification=n1-978560e353
docker system df
```

Daemon-wide disk usage includes unrelated projects.

| Resource | Before | After cleanup |
| --- | --- | --- |
| Images | 17 / 15.46 GB | 17 / 15.46 GB |
| Containers | 2 / 29.55 kB | 2 / 656.8 MB |
| Local volumes | 3 / 943.2 MB | 3 / 1.788 GB |
| Build cache | 28.12 GB | 28.97 GB |
