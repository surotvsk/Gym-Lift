# Wear OS companion: Play release log

## 2026-11-27: first Wear OS upload

- Bundle: `GymLift-WearOS-1.0.0-v124-vc1000022.aab` (package `surotvsk.gymapp`, versionName `1.0.0 (v124)`, versionCode `1000022`, minSdk 30).
- Wear OS bundles use `versionCode = 1000000 + tools/android/version.txt` (see `android/wear/build.gradle`), so they never collide with the phone bundle's code (22 for v124).
- Uploaded through Play Console with the form-factor switch set to **Wear OS only**. Wear has its own tracks, separate from the phone tracks.

### Tracks

| Track | State |
| --- | --- |
| Wear OS internal testing | Release `1000022 (1.0.0 (v124))` published, "Available to internal testers". No testers assigned yet. |
| Wear OS closed testing "Alpha" | Created. 178 countries (same as phone Alpha). Testers: Google Groups `gymquest-testers@googlegroups.com` and `gymlift-closed-testers@googlegroups.com` (same as phone Alpha). Feedback address: owner email. Release `1000022` saved but still waiting to be sent for review (shown as "not available in Google Play"). |
| Production | Not used. |

### Gotchas

- Re-uploading the same `.aab` to a second Wear track fails with "version code 1000022 already used". Use **Add from library** instead.
- Play warns that no deobfuscation (mapping) file is attached. This is non-blocking.
- The phone Alpha release (versionCode 22, v124) was already in review when the Wear Alpha release was saved. Check Publishing overview for the Wear change.

### How to try it

The watch app is the companion of the phone app and is installed from Google Play on a Wear OS watch (or the Wear OS emulator), by an account that is a tester on the track. Open the track's opt-in link on the phone, accept, then install Gym-Lift on the watch from Play on the watch or from the phone's Play listing ("Install on more devices").

## v129: timed cardio and watch auto rest

- Bundles: phone `GymLift-1.0.0-v129-vc32.aab` and Wear `GymLift-WearOS-1.0.0-v129-vc1000032.aab` (`tools/android/version.txt` = 32).
- **Upload both together.** Watch cardio needs the phone build that publishes `cardioPlan` in the offline pack and reports `cardio: true` from the Wear plugin. An older phone shows "Update Gym-Lift on your phone" on the watch; an older watch ignores the new fields.
- Phone: Workout tab has a primary **Start cardio workout** button (stopwatch for Run, Walk, Cycle, Row, Elliptical, Stairs, Custom; manual entry stays). The stopwatch survives reload and is stored in the active session only.
- Watch: Cardio stopwatch (pause, resume, save, discard) works offline, persists across process death and syncs as one `cardio` op in the offline journal. Auto rest (60/90/120 s) is watch-only.
- The screen stays on while the watch stopwatch is running in the foreground; there is no Ongoing Activity, tile or watch-face complication yet, so reopen Gym-Lift to see the clock.
- Not covered: real-device Bluetooth sync (only emulator and unit tests), watch Custom activities are unnamed, watch cannot start cardio while a phone workout is running.

## v130: cardio stopwatch on the watch face

- Bundles: phone `GymLift-1.0.0-v130-vc33.aab` and Wear `GymLift-WearOS-1.0.0-v130-vc1000033.aab`.
- Allow notifications on the watch to see the cardio stopwatch indicator on compatible watch faces. Tap it to reopen the stopwatch. The app launcher's Recents can show the elapsed time, including while paused. Wear OS controls how each surface displays it.
- The indicator disappears after saving or discarding. With notifications off, the stopwatch still works inside Gym-Lift.

## v132: watch-face complication, named custom cardio, cardio during a phone workout

- Bundles: phone `GymLift-1.0.0-v132-vc35.aab` and Wear `GymLift-WearOS-1.0.0-v132-vc1000035.aab`.
- New **Cardio** watch-face complication (short text): running stopwatch counts up on the face, paused shows the frozen time. Verified in the emulator on the Utility face.
- The phone adds an optional top-level `cardioNames` to the watch pack (saved custom cardio names, at most 8) and the watch may send `label` on a `custom` cardio op. Old phones never receive a label (the watch sends one only when the pack has `cardioNames`); old watches ignore the new pack field.
- The watch **Cardio** button now continues an active phone workout on the watch (needs a cardio-capable phone pack).
- Test browsers no longer write backup files to Downloads (`tests/sync/lib.js`).
- Not verified: continuing a phone workout on the watch with a real phone, real-device Bluetooth sync.

## v133: backup de-duplication

- Bundles: phone `GymLift-1.0.0-v133-vc36.aab` and Wear `GymLift-WearOS-1.0.0-v133-vc1000036.aab`. No Wear code changed since v132; the Wear build only carries the new version code.
- The automatic JSON backup is skipped when the data matches the last backup made on the device; the manual *Save backup now* always saves.

## v134: watch tile, quick-start activities, long-text complication

- Bundles: phone `GymLift-1.0.0-v134-vc37.aab` and Wear `GymLift-WearOS-1.0.0-v134-vc1000037.aab`.
- New **Cardio** tile (Gym-Lift colours): idle shows a start button, running shows the kind and a ticking time, paused shows the frozen time. Add it via the tile carousel's *+*. Verified in the emulator (tile shown with ticking time; opening the stopwatch page from the tile's launch extra).
- The first three phone-saved custom names are quick-start buttons in the watch activity list.
- The Cardio complication also supports the long-text type. A ranged (progress) complication was deliberately not added: it cannot tick between updates.
- `finish-discard.js` no longer counts the tutorial's start button as a second Finish button.
- `docs/android/TESTERS.md` explains how to find the 12 closed-test testers Play requires.

## v135: progress-ring complication

- Bundles: phone `GymLift-1.0.0-v135-vc38.aab` and Wear `GymLift-WearOS-1.0.0-v135-vc1000038.aab`.
- The Cardio complication also comes as a ring that fills toward a fixed 30-minute goal, with the stopwatch time in the middle. On watch faces that support dynamic values the system moves it by itself; on others it only refreshes when the stopwatch changes. Verified on the Classic face in the emulator (ring drawn, time ticking); ring growth over time not measured. Reviewed by Opus.

## v136: store and privacy fixes

- Bundles: phone `GymLift-1.0.0-v136-vc39.aab` and Wear `GymLift-WearOS-1.0.0-v136-vc1000039.aab`. No watch behaviour changed.
- The Health Connect rationale screen now opens the live privacy policy (`surotvsk.github.io/Gym-Lift/privacy.html`), not the old `Gymquest` site. Use the Gym-Lift URL in Play Console.
- The privacy policy now says the app is Gym-Lift and describes offline watch workouts, cardio data on the watch and saved cardio names.
- The store listing, data-safety and health docs are rewritten for Gym-Lift. Screenshots and the feature graphic are in `docs/android/screenshots/`.

## v137: Gym-Lift name in the app text

- Bundles: phone `GymLift-1.0.0-v137-vc40.aab` and Wear `GymLift-WearOS-1.0.0-v137-vc1000040.aab`. No watch behaviour changed.
- User-visible text in the app (all six languages), share titles, reminder notification title and the web notification default now say Gym-Lift instead of GymQuest. Push titles sent by the server still say GymQuest until the Edge Functions are redeployed.
- Store screenshots refreshed (sample user, watch face with the ring complication, Cardio tile).

## v138: Wear OS 3 fix and lint clean-up

- Bundles: phone `GymLift-1.0.0-v138-vc41.aab` and Wear `GymLift-WearOS-1.0.0-v138-vc1000041.aab`.
- **Fix:** the progress-ring complication (v135 to v137) used an API 33 call without a guard. On Wear OS 3 watches (API 30 to 32) the complication service could crash when the ring was added during a running stopwatch. The dynamic ring is now only used from API 33; older watches get a fixed ring value. The complication also refreshes every 5 minutes, so faces without dynamic values still move.
- Android lint (`:wear:lintRelease`, `:app:lintRelease`) now passes with no errors: the tile uses the public `CallbackToFutureAdapter`, and the Back handling is annotated.
- The watch picker in Settings uses 16 px text so iPhone Safari does not zoom in when it is tapped.
- Test fixes: `weight-memory.js` and `assisted.js` set the finish-dialog session the way the real dialog does. `assisted.js`, `warmups.js`, `suggest-ui.js` and `bento-update.js` fail or time out on the v128 build too and are unchanged.
- Server notification titles ("GymQuest" to "Gym-Lift") are prepared in `supabase/functions` but NOT deployed; see `supabase/README.md`.
- New `docs/android/play-console-answers.md` with drafts for the Play Console forms.

## v139: test fixes and the real-device checklist

- Bundles: phone `GymLift-1.0.0-v139-vc42.aab` and Wear `GymLift-WearOS-1.0.0-v139-vc1000042.aab`. No app behaviour changed since v138; only the version code and docs differ.
- Fixed tests: `assisted.js` (test server no longer hangs on lingering connections), `warmups.js` (the Change exercise button is in the exercise header), `suggest-ui.js` (compares two renders of the same screen), `bento-update.js` (installs the newest release with a different cache version as the "old" app; before, a clean checkout compared a build with itself), `program-session.js`, `media-close.js` and `community-scroll.js` (honour `GQ_TEST_PORT` / create the work folder).
- The whole `tests/app` suite was also run on a clean v134 checkout. Its failures were the same set (the four stale tests above plus `weight-memory`, `ios-zoom`) plus parallel-load flakes that pass when run alone, and `bento-parity`, which needs a git checkout.
- New `docs/android/REAL-DEVICE-CHECKLIST.md` (about 15 minutes on your own phone and watch).

## v140: tester page and links

- Bundles: phone `GymLift-1.0.0-v140-vc43.aab` and Wear `GymLift-WearOS-1.0.0-v140-vc1000043.aab`. No watch behaviour changed.
- New `testers.html` (English and Slovak) with the Google Group link and the Play test link, excluded from the service worker like `privacy.html`. New web-only Settings link "Help test the Android app" (hidden in the Android app). README header now says Gym-Lift with the tester link.
- `docs/android/TESTERS.md` uses the real links; new `docs/android/tester-posts.md` has ready-to-paste posts for each site.

## v141: Community messaging and sideways scroll fixes

- Bundles: phone `GymLift-1.0.0-v141-vc44.aab` and Wear `GymLift-WearOS-1.0.0-v141-vc1000044.aab`. No watch behaviour changed.
- The page could be panned left and right on the You tab (filter chips were 4 px wider than the page). Fixed, plus extra overflow guards; the page now scrolls only up and down.
- Community: the Messages and Community screens no longer show at once, a late-finishing post no longer hijacks Messages, sends time out after 20 s instead of getting stuck, and "Open chat" after sharing a workout lands in Messages. New tests: `tests/app/page-axis.js`, `tests/app/community-flow.js`.
