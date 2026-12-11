# Finding closed-test testers

Google Play requires a new personal developer account to run a closed test with **at least 12 testers who stay opted in for 14 days in a row** before you can apply for production. Aim for **20 to 25 sign-ups**, because some people never install or leave early. The count is of opted-in testers, not of installs, but testers who install and open the app are the ones that show real feedback.

## Before you ask

1. In Play Console open **Testing → Closed testing → (your track) → Testers** and make sure the list uses a Google Group (`gymquest-testers@googlegroups.com` is already set up). Adding people to the group is enough; you do not edit the track each time.
2. The tester page `testers.html` already contains the group link (`https://groups.google.com/g/gymlift-closed-testers`) and the standard opt-in link (`https://play.google.com/apps/testing/surotvsk.gymapp`). In Play Console, open the track's *Testers → How testers join* and check that the copied link matches; if it differs, change it in `testers.html`. Original note: copy the track's **opt-in link** (*Testers → How testers join*). Testers must open it **with the Google account that is in the group**, tap *Become a tester*, then install from Play.
3. Upload the newest phone bundle to the track first. Upload the Wear bundle on the Wear track only if you also want watch testers, and tell watch testers to install the phone app first.
4. A tester only needs an Android phone (Android 8 or newer) and a Google account. A Wear OS watch is optional.

## Where to find people

| Source | Notes |
| --- | --- |
| Friends, family, gym partners | Fastest. Ask them directly and help them opt in. |
| Classmates and university groups | Many people with Android phones in one place. |
| Gym and fitness communities (local Slovak and Czech groups, Reddit r/fitness-style app-testing threads, r/AndroidClosedTesting, Discord servers for app testing) | Read each community's self-promotion rules first. |
| Tester-swap communities | Other indie developers also need 12 testers; you test their app and they test yours. Be honest about it. |
| Your own GymQuest users (when Community is live) | An in-app mention is the most relevant audience. Do not offer money for installs or reviews: Play bans incentivised ratings. |

Do not use paid install services: they violate Play policy and risk the developer account.

## Message to send (English)

> Hi! I built **Gym-Lift**, a free workout tracker (no ads). It is in closed testing on Google Play and I need testers for 14 days.
>
> 1. Open this page on your phone and follow the two steps (join the Google Group, then open the test link with the same Google account): **https://surotvsk.github.io/Gym-Lift/testers.html**
> 2. Install the app from Play and keep it installed for 14 days.
>
> Please open it a few times, log a workout or a run, and tell me anything confusing or broken. Thank you!

## Message to send (Slovak)

> Ahoj! Urobil som **Gym-Lift**, bezplatný tréningový denník (bez reklám). Je v uzavretom testovaní v Google Play a na 14 dní potrebujem testerov.
>
> 1. Otvor túto stránku v telefóne a urob dva kroky (pridaj sa do Google skupiny, potom s tým istým Google účtom otvor testovací odkaz): **https://surotvsk.github.io/Gym-Lift/testers.html**
> 2. Nainštaluj appku z Play a nechaj ju nainštalovanú 14 dní.
>
> Prosím, párkrát ju otvor, zapíš tréning alebo beh a napíš mi, čo je nejasné alebo nefunguje. Ďakujem!

## While the 14 days run

- Track the count in *Testers* every few days; add more people if someone drops out, because the 14 days apply to the group of opted-in testers.
- Message testers on day 3 and day 10 with a reminder to open the app, and ask what they liked and what failed. Real feedback is also what Google asks about when you apply for production.
- Do not ship a new bundle to the track so often that testers have to keep updating; one or two updates in 14 days is plenty.
- When day 14 passes with 12 or more opted-in testers, open **Dashboard → Apply for production** and answer the questions (how you recruited testers, what feedback you got and what you changed).

## What I cannot do for you

I cannot post in communities, message people, or add anyone to the Google Group. The group, the opt-in link and the application form are in your Play Console and Google account.

## Where to post

Ready-to-paste posts for each site are in [tester-posts.md](tester-posts.md). I could not post anything myself: posting needs your own accounts, and every community here asks that a real person post under their own name.
