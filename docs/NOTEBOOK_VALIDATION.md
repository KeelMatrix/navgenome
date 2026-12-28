# Benchmark notebook verification

> Historical verification record. Screenshots, navigation, dependencies and results reflect the revision tested. See the [current reproduction steps](../CONTRIBUTING.md#local-verification).

This record covers implementation revision a301df1 and the Windows and Linux checks run on November 18, 2026. The previous [alpha verification](VALIDATION.md) covers the reviewed baseline 6f9e7b3. Measurements here use the notebook revision.

## Native Windows

Windows x64, Node.js 26.7.0, npm 11.4.1, Playwright 1.65.1, and Chromium headless shell 159.0.8154.6.

```powershell
npm.cmd run verify:install
npm.cmd run verify:headless
npm.cmd run verify:browser
npm.cmd audit --include=dev --json
npm.cmd view picomatch version
```

The clean install preserved the lockfile at SHA-256 f64126c2dcc1f0aed28bff10d922fe63e6864583c89056939b84ba0a37ff5c77. All 150 tests across 12 files passed, along with type checking and the production build. The repeated two-layout reports were byte-identical at SHA-256 46c1a121511e2d4edb6f834e802752b5368866e75522a81a16096debc37b710d. CLI replay verified both layouts exactly.

All ten production Playwright tests passed under /navgenome/ with one browser worker. The tests covered workspace navigation, retention of the cancelled prefix after late worker delivery, named evidence across reload and controller changes, storage quota, keyboard activation and focus, and the 390 px viewport. CLI and browser agreed on explicit rounding and discrete mismatch fixtures. The CLI rejected roundoff by default, accepted it with --allow-roundoff, and continued to reject the discrete mismatch. The Chromium–Node fixture differed by at most 3.3491005524410866e-9 in continuous values.

The largest-input profile used eight hard layouts, 32 recorded training IDs, a 35 × 64 × 2 controller, and a valid JSON report padded to 1,000,000 bytes. Across two Windows runs, the browser measured 47.6–58.3 ms in the synchronous planning interaction and 64.1–94.1 ms from file selection to imported status, including asynchronous file reading and hashing. Each episode used 60 steps because parsing does not run the episodes. These one-off actions stayed under 100 ms in the measured runs, so they stayed on the main thread. Timings on slower machines remain unmeasured.

Both verification scripts put builds and outputs in unique temporary directories. Browser verification binds an available loopback port and stops the server at exit. It retains its own artifacts if a test fails.

## Linux Docker

Docker Engine 29.7.2 through Docker Desktop, Debian Bookworm x64, Node.js 24.21.0, and Playwright 1.65.1. The verification build passed the frozen install check. The verification build and capped headless container passed 150 tests, type checking, build, and exact repeated CLI replay. The headless report bytes also matched the Windows fixture.

```powershell
docker system df
docker build --label org.navgenome.verification=navgenome-notebook-20261118-a --target verification -t navgenome-notebook-20261118-a-verify .
docker build --label org.navgenome.verification=navgenome-notebook-20261118-a --target runtime --build-arg BASE=/navgenome/ -t navgenome-notebook-20261118-a-runtime .
docker create --name navgenome-notebook-20261118-a-headless --label org.navgenome.verification=navgenome-notebook-20261118-a --cpus 2 --memory 1g --pids-limit 128 navgenome-notebook-20261118-a-verify npm run verify:headless
docker start -a navgenome-notebook-20261118-a-headless
docker run -d --name navgenome-notebook-20261118-a-runtime --label org.navgenome.verification=navgenome-notebook-20261118-a --read-only --cap-drop ALL --security-opt no-new-privileges=true --cpus 1 --memory 192m --pids-limit 64 -p 127.0.0.1::4173 navgenome-notebook-20261118-a-runtime
docker port navgenome-notebook-20261118-a-runtime 4173/tcp
```

The non-root runtime served the app and controller with HTTP 200 on 127.0.0.1:55535/navgenome/. Its asset URLs used the configured base. The task browser image installed Playwright's locked Chromium headless shell and Linux libraries with this local Dockerfile.

```dockerfile
FROM navgenome-notebook-20261118-a-verify
RUN npm exec playwright install -- --with-deps --only-shell chromium
```

```powershell
docker build --label org.navgenome.verification=navgenome-notebook-20261118-a -f .local/navgenome-notebook-20261118-a.Dockerfile -t navgenome-notebook-20261118-a-browser .
docker create --name navgenome-notebook-20261118-a-chromium --label org.navgenome.verification=navgenome-notebook-20261118-a --network container:navgenome-notebook-20261118-a-runtime --cpus 2 --memory 1536m --pids-limit 160 --shm-size 256m -e NAVGENOME_BROWSER_URL=http://127.0.0.1:4173/navgenome/ navgenome-notebook-20261118-a-browser node node_modules/@playwright/test/cli.js test
docker cp browser/workflows.spec.ts navgenome-notebook-20261118-a-chromium:/app/browser/workflows.spec.ts
docker start -a navgenome-notebook-20261118-a-chromium
```

All ten tests passed against the production runtime in **Linux-native Chromium** 159.0.8154.6. The first run exposed a test race between the pause button and the worker's final snapshot. The rerun waited for that snapshot before reading the episode step. The bounded profile measured 32.9 ms to plan and 48.7 ms from import to status.

## Platform and dependency status

Native macOS **not run**. The headless gate checked the locked macOS x64 and ARM64 native variants as well as the Windows and Linux variants. Runtime results cover Windows x64 and Linux x64.

The full development-inclusive audit flagged seven package entries, including the direct advisory for picomatch 4.0.7, transitive reports through Vite, and the Vitest development stack. The registry reported picomatch 4.0.7 as latest and the advisory listed no patched version. The Tinypool and Vitest mocker fixes require newer major lines than the locked dependencies. Dependency versions stayed pinned. These findings applied to the historical lockfile. Run `npm audit` against the current lockfile for updated results. [Picomatch advisory](https://github.com/advisories/GHSA-fc5q-39xc-vjpf) · [Tinypool advisory](https://github.com/advisories/GHSA-85c8-ppgw-ccpr) · [Vitest mocker advisory](https://github.com/advisories/GHSA-qxg6-89mg-rqv8)

## Docker cleanup

The task used label `org.navgenome.verification=navgenome-notebook-20261118-a`. After inspecting names, IDs and labels, the task removed runtime container `0d151636fc92`, Linux headless container `8e7ec5c0af0e`, Chromium container `9496e0bb80f5`, and images `0d798402a489`, `59a6d14f9b76`, and `0a174e0b149e`. Final label queries returned no task containers or images. Shared images, volumes and builder caches were left in place.

Docker system df snapshots are daemon-wide.

| Resource | Before | After cleanup |
| --- | ---: | ---: |
| Images | 14.81 GB | 14.81 GB |
| Containers | 0 B | 0 B |
| Volumes | 3.588 MB | 7.195 MB |
| Build cache | 27.22 GB | 28.07 GB |
