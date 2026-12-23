# Tasky 8.2.3-sync

Use master for current Android, web client and planning server code. The Android package is app.baytna.taskywird, version code 823. The main branch only contained the initial README at handoff. Start with [Dot handoff](DOT_HANDOFF.md).

The source tree excludes recordings, signing material, user data, service configuration and compiled packages. Supply your own authorized recording via -AdhanFile. Older branches have separate asset histories. Never redistribute personal-use audio. This is a source handoff, not an app-store release.

## PC verification

Use the existing installed Node dependencies, Chromium, Playwright, Android SDK, JDK, local engine and signing identity. Set TASKY_PLAYWRIGHT and TASKY_CHROMIUM to existing paths before browser tests.

    node --test --test-concurrency=2 v5/dot-gateway.test.mjs v5/planning-service.test.mjs v5/cloud-redirect.test.mjs v5/exchange.test.mjs v5/compact.test.mjs v5/coordination.test.mjs v5/journey79.test.mjs v5/work-rules.test.mjs v5/v75.test.mjs
    node v5/android820-build.mjs --dot-local
    node v5/dot-phone-smoke.mjs

For the next update choose a version code above all delivered builds. Run scripts/build-android.ps1 with -ExistingOnly -TaskyWird -Dist .preview/dot-local-822 -BuildHome <private-build-folder> -AdhanFile <authorized-ogg> -VersionName <new-name> -VersionCode <higher-code>. The directory name is historical. Check the manifest and signer before delivery. No credentials or real storage are required by the isolated integration tests.
