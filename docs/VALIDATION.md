# Local alpha verification

> Historical verification record. Screenshots, navigation, dependencies and results reflect the revision tested. See the [current reproduction steps](../CONTRIBUTING.md#local-verification).

This historical record covers the initial alpha. See [Benchmark notebook verification](NOTEBOOK_VALIDATION.md) for current platform results and dependency findings.

Verified November 18, 2026 against the alpha benchmark and replay implementation. Runs used a small seeded fixture, two Vitest workers, and one Playwright worker. GitHub Actions stayed disabled.

## Native Windows

Windows x64, Node.js 26.7.0, npm 11.4.1, and Playwright Chromium 159.0.8154.6.

```powershell
npm.cmd run verify:install
npm.cmd run verify:headless
npm.cmd run benchmark -- --layouts 2 --output results/alpha-smoke.json
npm.cmd run benchmark -- --verify results/alpha-smoke.json
npx.cmd playwright install chromium
npm.cmd run verify:browser
```

- The clean frozen install preserved the lockfile. Running npm in a clean isolated Linux dependency directory repaired its platform entries without changing the versions of existing locked packages.
- The headless gate passed 141 tests across 11 files, strict TypeScript checking, and the production build. The two repeated headless benchmarks exported identical bytes, and exact CLI verification passed. The two-layout report SHA-256 was 46c1a121511e2d4edb6f834e802752b5368866e75522a81a16096debc37b710d.
- The five production browser tests passed under /navgenome/. They covered training controls, worker recovery, switching workspaces, malformed and racing imports, the solved and blocked examples, cancellation and restart, report export/import, exact failure replay, keyboard activation and focus, and 1024 px and 390 px layouts. The suite found no unexpected page errors.
- In Chromium, a 250 ms sample of the reviewed baseline requested 16 animation frames when paused and 15 when complete. The alpha build requested zero frames in each state. Both measurements used the same 60-step controller and browser.
- Cross-runtime fixture comparison matched geometry, random action seeds, success flags, step counts, checkpoints, and collision counts. Chromium and Node.js differed by up to 3.3491005524410866e-9 in continuous metrics. The browser's worker and interactive replay matched exactly. The small cross-runtime discrepancy is consistent with floating-point differences in native math and does not establish a universal tolerance for other fixtures.

## Linux Docker

Docker Desktop Linux x64, Node.js 24.21.0. A clean isolated npm ci on baseline 33d805d953c20b6acd5cc8c7a695838a0aeea0e4 failed with EUSAGE and missing esbuild and Rollup records. The repaired lockfile installed in the dependency stage and passed its SHA-256 check before and after installation.

```powershell
docker system df
docker build --label org.navgenome.verification=navgenome-alpha-1118 --target verification -t navgenome-alpha-1118-verify .
docker run --rm --name navgenome-alpha-1118-headless --label org.navgenome.verification=navgenome-alpha-1118 --cpus 2 --memory 1g --pids-limit 128 navgenome-alpha-1118-verify npm run verify:headless
docker build --label org.navgenome.verification=navgenome-alpha-1118 --target runtime --build-arg BASE=/navgenome/ -t navgenome-alpha-1118-runtime .
docker run -d --name navgenome-alpha-1118-runtime --label org.navgenome.verification=navgenome-alpha-1118 --read-only --cap-drop ALL --security-opt no-new-privileges=true --cpus 1 --memory 192m --pids-limit 64 -p 127.0.0.1::4173 navgenome-alpha-1118-runtime
docker port navgenome-alpha-1118-runtime 4173/tcp
$env:NAVGENOME_BROWSER_URL = 'http://127.0.0.1:53465/navgenome/'
npx.cmd playwright test
```

The verification target and capped container each passed 141 tests, type checking, the production build, repeated benchmarks, and exact report replay. The report bytes also matched the Windows headless fixture. The runtime served the production build as user node at 127.0.0.1:53465/navgenome/. All five browser tests passed against it from Windows, including module worker startup, fetching the bundled example, report import, and exact replay. Chromium ran on Windows for this check.

The runtime image contains the static build and its small HTTP server, with no application dependencies installed in the final layer. For local use, the server listens on loopback by default. For Docker, bind the published port to loopback as shown above.

## macOS and other supported architectures

macOS native execution **not run**. The headless gate checked that the lockfile contains esbuild and Rollup native entries for macOS x64 and ARM64, Linux x64 and ARM64, and Windows x64 and ARM64. Native results cover Windows x64 and Linux x64 only. Node.js 22.12+ within 22.x, 24.x, and 26.x are declared based on package engine requirements. The executed platform/runtime pairs were Windows 26.x and Linux 24.x.

The same local commands can be run on macOS or Linux with npm in place of npm.cmd. On Linux, Playwright may require system packages for Chromium. The Linux container gate covers headless verification. Native macOS and Linux Chromium checks remain release verification gaps.

## Interpretation

Benchmarks use separate layout and random-action seed sequences derived from an unsigned 32-bit master seed. Rows become eligible for comparison only when all three policies finish. Reports preserve exact settings and action seeds. An imported hash checks document integrity. Replay checks whether the recorded measurements reproduce.

NavGenome is an experimental simulator. Training scores, exploratory benchmark outcomes, and held-out evaluation each answer different questions. The recorded blocked example remains available, and results do not establish performance on physical robots.

## Docker cleanup

The verification resources used label `org.navgenome.verification=navgenome-alpha-1118`. Disposable baseline containers `b99835e7fb87` and `2d48fdd64444`, lock repair container `8f7ad68aa463`, and capped headless container `d399cf3663f0` used `--rm`. After checking IDs, tags, and labels, the runtime container `17e46d503424` and the runtime and verification images `887c8759d4aa`, `9f7c9c6e91d2`, and `8a6779c2b517` were removed. The final label queries returned no containers or images. Shared images, volumes, and the default builder cache were left in place.

Docker system df snapshots are daemon-wide and can include concurrent activity.

| Resource | Before | After cleanup |
| --- | ---: | ---: |
| Images | 14.57 GB | 15.28 GB |
| Containers | 319.3 MB | 484.7 MB |
| Volumes | 0 B | 3.588 MB |
| Build cache | 26.70 GB | 27.22 GB |
