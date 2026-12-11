# Real-device checklist (about 15 minutes)

Everything on the watch has so far been tried only in an emulator and in unit tests. Run this once on
your own phone and Wear OS watch before you rely on the release, and again if a new build changes the
watch. Tick each box. If something fails, write down the step number, what you saw, the phone and watch
model and the app version (Settings shows `1.0.0 (vNNN)`; the watch shows it in Play or Settings → Apps).

**You need:** the phone and watch builds from the same release (phone `vcNN`, watch `vc10000NN`), the
phone and watch paired and charged, Bluetooth on, and about 10 minutes of free time.

## A. Link the watch (3 min)

- [ ] **A1.** Phone: open Gym-Lift → Settings → **Watch**. Pick your watch and allow access. Turn on **Offline workouts**.
- [ ] **A2.** Watch: open Gym-Lift. It shows the home screen without "Phone unavailable" within about 30 seconds.
- [ ] **A3.** Watch: the home screen shows **Start cardio workout**. (If it says "Update Gym-Lift on your phone" or "not ready", open Gym-Lift on the phone once and wait a minute.)

## B. Phone cardio timer (2 min)

- [ ] **B1.** Phone: Workout tab → **Start cardio workout** → choose Run → **Start timer**. The timer counts up.
- [ ] **B2.** Close the app completely and reopen it. The timer is still running with the right time.
- [ ] **B3.** Tap **Pause**, then **Finish**, save the duration, then finish the workout. History shows one workout with the run.

## C. Watch cardio, offline, imported once (4 min)

- [ ] **C1.** Turn **Bluetooth off on the phone** (or move the phone out of range).
- [ ] **C2.** Watch: **Start cardio workout** → pick Cycle. The stopwatch counts up and the screen stays on.
- [ ] **C3.** Pause, then Resume. The time does not jump.
- [ ] **C4.** **Save cardio**, then **Finish workout**.
- [ ] **C5.** Turn Bluetooth back on. Within a minute or two the phone history shows **one** new workout with a Cycle entry of the saved length. It must not appear twice. Open Gym-Lift on the phone if it does not appear.
- [ ] **C6.** Repeat C2 and pick **Other** and a saved custom name, if you have one. The name shows on the watch and on the phone.

## D. Watch face, tile and Back (2 min)

- [ ] **D1.** Start a watch stopwatch. Go to the watch face and open the face editor. Add the **Cardio** complication (in the ring slot if the face has one). It shows the time and keeps counting.
- [ ] **D2.** Tap the complication. Gym-Lift opens on the stopwatch.
- [ ] **D3.** Add the **Cardio** tile from the tile list. It shows the activity and a ticking time; tapping it opens the stopwatch.
- [ ] **D4.** In Gym-Lift on the watch, press Back from the cardio page. It goes back one page, and only closes the app from the home page.
- [ ] **D5.** Save the stopwatch. The complication and tile go back to "Cardio" and the ring is empty.

## E. Cardio during a phone workout (2 min)

- [ ] **E1.** Phone: start a normal strength workout from a plan.
- [ ] **E2.** Watch: the home screen offers **Cardio**. Tap it, time a short activity, **Save cardio**.
- [ ] **E3.** Phone: finish the workout. History shows the strength sets and the cardio entry in one workout.

## F. Alerts and wording (1 min)

- [ ] **F1.** Phone: send yourself a chat message from a second account, or wait for a reminder. The notification title says **Gym-Lift** (not GymQuest).
- [ ] **F2.** Phone: Settings and the backup banner say Gym-Lift everywhere you look.

## G. Only if you submit the foreground-service form (5 min extra)

Play expects real-device results for the interval timer. Start a warm-up or stretching sequence, then:

- [ ] **G1.** Lock the screen. The gong sounds at each work/rest boundary and the notification shows Pause and Stop.
- [ ] **G2.** Pause and Stop from the notification both work, and the notification disappears after Stop.
- [ ] **G3.** Reboot or force-stop the app during a sequence. It does not restart by itself.
- [ ] **G4.** Deny the notification permission. The app says so honestly instead of failing silently.

## What to send me

For each failed step: the step number, a screenshot or short screen recording, and what you expected.
For a crash: the time it happened, so I can look for it in Play Console's Android vitals once the build
is live. Steps that pass need no report.
