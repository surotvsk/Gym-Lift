# Play Console form answers (drafts for the owner to paste)

I cannot sign in to Play Console, so none of this is submitted. Check each answer against what the form
actually asks on the day. Play changes the wording of these forms often.

## App content

| Form | Answer |
| --- | --- |
| Privacy policy URL | `https://surotvsk.github.io/Gym-Lift/privacy.html` (the old `Gymquest` address redirects here, but use this one) |
| Ads | No ads |
| App access | All features work without an account. Community needs a free account; give reviewers a dedicated review account only if they ask (do not use the permanent test accounts) |
| Target audience | 16 and older (Community is 16+). Not designed for children |
| Content rating (IARC questionnaire) | Category: utility / fitness. Violence none, sexual content none, language none, controlled substances none, gambling none. **User-generated content: yes** (Community posts, photos and chat, moderated and blockable, 16+). **Users can interact or share personal information: yes** (chat, profile). **Shares location: no** |
| Data safety | `docs/android/data-safety.md` |
| Health apps declaration | `docs/android/health-declaration.md` (the app is a fitness tracker, not a medical app) |
| Government / financial / news / COVID | No |
| Account deletion | In-app: Settings → Community → Delete my community account. Web: `https://surotvsk.github.io/Gym-Lift/privacy.html#delete` |

## Foreground service declaration (`specialUse`)

Paste into the declaration form.

**Service:** `GymPhaseService`, type `specialUse`. The manifest subtype text is:
"User-started finite workout warm-up and stretching interval timer. Immediate work/rest boundaries and media-volume gongs continue with the screen off; delaying them defeats the timer. Ongoing notification provides Pause and Stop; no tracking sensors or repeating idle alarms."

**What the user does:** the user taps Start on a warm-up or stretching sequence. The app runs a fixed list of work and rest intervals.

**Why a foreground service is required:** the user locks the phone or switches apps while exercising. The sequence must still sound a gong exactly at each work/rest boundary and show a lock-screen notification with Pause and Stop. If Android deferred or killed the work, the boundaries would be late or missing and the timer would be useless.

**Why other APIs do not fit:** WorkManager and similar deferred jobs can run minutes late, which defeats an interval timer. Exact alarms alone cannot show the ongoing Pause/Stop controls or keep the audio session. The service uses no location, camera, microphone or health sensor.

**Lifetime and limits:** it starts only after a user tap, ends when the sequence finishes or the user taps Stop, and never restarts by itself. It does not run in the background otherwise.

**Demo video (you record, then paste a link):** a 30 to 60 second screen recording, uploaded as unlisted on YouTube. Shot list:
1. Open Gym-Lift on the phone and start a warm-up or stretching sequence.
2. Lock the screen (show the lock-screen notification with Pause and Stop).
3. Let one work-to-rest boundary pass and show the gong and the updated notification.
4. Tap Pause, then Stop from the notification, and show that the notification disappears.

Before submitting, `PLAY-RELEASE.md` asks for recorded results on a real device (screen off, Doze, reboot, permission denial). Those have not been run on a real device, only on the emulator.

## Exact alarm permission (`SCHEDULE_EXACT_ALARM`)

If Play asks for a declaration: the permission is used only for the user's own rest-timer end alert (the legacy Rest timer), so the alert fires on time while the phone is idle. It is user-revocable, and the app works without it with a note that alerts may be late.

## Wear OS

The watch app uses the same package. It declares `POST_NOTIFICATIONS`, `VIBRATE`, `SCHEDULE_EXACT_ALARM` and `RECEIVE_BOOT_COMPLETED` for the watch rest timer and the cardio stopwatch notification. The data-safety answers do not change (nothing is sent to a server by the watch). Screenshots: `docs/android/screenshots/wear-*.png`. Create the Wear release in the Wear OS form-factor tracks.

## Production access application (after 14 days)

Questions Play usually asks, with honest answers to fill in from what actually happens:
- **How did you recruit testers?** Friends, classmates, gym and fitness communities (see `TESTERS.md`). Do not claim anything that did not happen.
- **How many testers and how engaged?** Use the Play Console tester count and the feedback you received.
- **What feedback did you get and what did you change?** Summarise real reports and the version that fixed each one.
- **Is the app ready for production?** Point to the release checks and the changes made from feedback.
