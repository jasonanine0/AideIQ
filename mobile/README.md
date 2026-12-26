# AideIQ mobile

ReportRight for staff and supervisors. Staff start an incident report, record or type the answers, and send it. Supervisors review it, add the DDD code and level, and approve it or send it back. React Native with Expo, TypeScript throughout. Talks to the API in `../api`.

## Run it

Start the API first (see `../api/README.md`), seeded with demo data, and add the web origin to its `CORS_ORIGINS` if you use the browser.

```bash
npm install
EXPO_PUBLIC_API_URL=http://localhost:4000 npx expo start
```

Press `w` for the browser, or scan the QR code with Expo Go. On a phone, `localhost` means the phone, so use your computer's LAN address instead, for example `EXPO_PUBLIC_API_URL=http://192.168.1.20:4000`.

```bash
npm test          # form logic
npm run typecheck # strict, unused code is an error
```

## What's in this build

| Screen | What it does |
|---|---|
| Opening the app | The launch screen is the canvas colour of the first screen with the AideIQ mark in night, so the phone doesn't flash white or show a placeholder before sign in. It only shows on a real build, not in Expo Go or the browser. |
| Sign in | Work email and password. Wrong details, a locked account and the reason you were signed out (idle, expired, off shift) each get a plain message. Against a server in dev mode, one tap demo accounts show below. Staff set up for more than one house are then asked which house they're at, home house marked; a house with no shift for them now says so and lets them pick again. |
| Every screen | Names the house signed in to, under the title, so staff who cover more than one house always know which one they're filing for. |
| Change password | From the home screen. At least 12 characters. |
| Incident reports | Reports sent back to you, with the supervisor's reason, then your drafts. Submitted reports are not shown. Opening the list first sends any answers still waiting on the phone, and says "Not sent yet" while some can't go. |
| Who was involved? | Clients in your own house, by initials and agency ID. |
| Incident report | Record what happened in your own words, and the answers fill in, each marked "From recording" until you change it. Or type them: when, what happened, what you did, injury, guardian. Saves automatically about a second after you stop typing, and again when you leave. With no connection the footer says the answers are saved on the phone and will send when you're back online, and it keeps trying. Tapping Send lists any unanswered questions in plain words instead of sending. Warns when the guardian has not been told within 2 hours. |
| Sent | Confirmation and a reference number. |
| Reports to review (supervisor) | Reports waiting for review, oldest first, flagged for a missing or late guardian call, injuries and 911 calls. Then reports sent back and recent approvals. While the list is open it checks once a minute for newly sent reports and shows them without a refresh, marked New until opened, with a count beside the heading and in the browser tab. A recording's A+ suggestion is red and an A amber, on both the badge and the row's icon, so they stand out from a B. |
| Staff shifts (supervisor) | From "Manage shifts" on the review list, which also says who is on now. The next two weeks of shifts, grouped by day. |
| Shift (supervisor) | Add a shift for someone in the house, or for staff from another house who cover this one too, shown with their home house in brackets: Today, Tomorrow or another day, and 7 to 3, 3 to 11 or 11 to 7 in one tap, or typed times. An end before the start runs past midnight. A shift under way can only have its end changed, and removing it ends it now so the record stays. Removing takes a second tap. Overlaps are refused with the shift that's in the way, naming the other house when it's there. |
| Staff accounts (supervisor) | From "Manage staff" on the review list, which also says how many are locked out. Everyone with an active staff account in the house, with "Locked out" beside anyone locked. There is no Add button when the agency signs in with Microsoft. |
| Staff account (supervisor) | Tapping someone. Add a shift for them, unlock a locked account (they keep their password), or reset a forgotten password. Reset takes a second tap, then shows the new temporary password once, the same way as Add staff, with only Done to leave. Unlock and reset are hidden when the agency signs in with Microsoft. |
| Add staff (supervisor) | Full name and work email. The temporary password is then shown once, large and selectable, with a reminder to hand it over in person. There is no back arrow or swipe while it's up, only Done or "Add a shift" for the new person, who is then already picked. |
| Pilot numbers (supervisor) | A card on the review list says in one line how many reports were sent in the last 30 days, how long they took on average from start to send, and how many were sent back. "See pilot numbers" opens the full screen: the average and middle time from opening a report to sending it the first time, and the share of reports sent back at least once, for the last 30 or 90 days, with the dates they cover. Each report counts once, however often it went back and forth. |
| Review (supervisor) | Staff's answers read only, with the recording transcript if there is one. The supervisor picks the Circular #14 code from a list, each code with its level and a short plain label: the codes that fit the incident type staff chose come first, and "Show every code" opens the rest. The supervisor then picks the level (the recording's suggestion is shown, never preselected, and an A+ or A suggestion gets its own notice saying what that level would mean), and records the guardian call if staff didn't. If that level is lower than the one the circular gives the code, a warning says so before approving. Approve locks it, and approved reports have Download PDF (share sheet on a phone, a normal download in a browser). Send back asks for a note that staff see at the top of the report. When staff send a report again after a send back, a "What staff changed" card at the top shows the note they were answering and each answer they changed, before and after, newest send first. Answers the supervisor filled in while reviewing are not counted as staff changes. If the changes can't be loaded the card says so, and the report still opens. Below the review, "Who opened this" lists everyone who started, opened, changed, sent, sent back, approved or downloaded the report, and who looked at its history or this list, newest first, from the audit log. The same person doing the same thing several times in a row is one line with a count. It is asked for once the report has opened, so it ends with this visit, and again after a PDF download. It shows the newest eight, with "Show all" for the rest. |

## Build for TestFlight and Google Play

`eas.json` has two build profiles. `production` makes store builds (an `.ipa` for TestFlight, an `.aab` for Google Play) and numbers each one itself. `preview` makes builds you install straight from a link: an APK on Android, and on iPhone only for devices you register first with `eas device:create`. `eas submit` sends production builds to TestFlight and to Google Play's internal testing track. The bundle ID and Android package are both `app.aideiq.mobile`.

Every build checks that `EXPO_PUBLIC_API_URL` is an `https://` address before it starts (`scripts/check-build-env.js`, run by the `eas-build-pre-install` hook), so a store build can never quietly point at `localhost`.

### What Jason has to do once

1. Join the Apple Developer Program (paid, yearly) and open a Google Play developer account (one off fee). A personal Play account has to run a closed test with at least 12 testers for 14 days before it can publish to everyone; an organisation account doesn't, but needs a D-U-N-S number. Internal testing works either way.
2. Make a free Expo account, then on your computer: `npm install -g eas-cli`, `eas login`, and in `mobile/` run `eas init`. That links the project and adds its ID and owner to `app.json`; commit that change.
3. If you want a different bundle ID than `app.aideiq.mobile`, change `ios.bundleIdentifier` and `android.package` in `app.json` now. Neither can change once a build is in the stores.
4. Give each profile the API's address (plain text is fine, it isn't a secret):
   ```bash
   eas env:create --environment production --name EXPO_PUBLIC_API_URL --value https://<your api> --visibility plaintext
   eas env:create --environment preview --name EXPO_PUBLIC_API_URL --value https://<your api> --visibility plaintext
   ```
5. iPhone: `eas build -p ios --profile production`. It asks you to sign in to Apple and makes the certificates for you. Then `eas submit -p ios --latest`, which creates the app in App Store Connect the first time. In App Store Connect, under TestFlight, add people from your team as internal testers (up to 100). Internal testers get it without Apple's review.
6. Encryption: `app.json` tells Apple the app uses no encryption beyond what's exempt (`ios.config.usesNonExemptEncryption: false`), because it only uses HTTPS and the phone's own keychain. Check that's still true before each release, or App Store Connect will ask.
7. Android: in Play Console choose Create app, and work through "Set up your app" (privacy policy link, data safety, app access and the rest). Make a Google service account key by following [expo.fyi/creating-google-service-account](https://expo.fyi/creating-google-service-account), then give it to EAS with `eas credentials --platform android` (production, Google Service Account). Then `eas build -p android --profile production` and `eas submit -p android --latest`. The release lands on internal testing as a draft; add your testers' emails under Internal testing and roll it out.
8. Once the Play store listing is complete, change `releaseStatus` in `eas.json` from `draft` to `completed`, so later builds go straight to testers.

Testers sign in with a real AideIQ account on that API, and every check still applies: they need a shift, and they must be at the house if its location is set.

### Each build after that

```bash
eas build --profile production --platform all --auto-submit
```

Build numbers go up by themselves. Change `version` in `app.json` when you want testers to see a new version number.

## Design

The rules, and the reasons for them, are in [docs/DESIGN.md](../docs/DESIGN.md). In short: pine is the brand and the main action, dark panels are for speaking, the highlighter marks only words someone really said, and amber and red mean something needs action. Titles are Schibsted Grotesk, everything else is Inter, and icons are [lucide](https://github.com/lucide-icons/lucide). The styles live in `src/theme.ts` and `src/ui/`. The app icons and the launch screen mark are drawn by `scripts/icons.py`.

## How it behaves

1. Signs out after 5 minutes with no touches or key presses, including time in the background.
2. On a phone the session token is kept in the device keychain. In the browser it is kept in memory only, so closing the tab signs you out.
3. Only changed answers are sent to the server. Clearing an answer clears it on the server too.
4. If a save fails, the footer says so and Send will not submit stale answers.
5. Answers are put in the device keychain before each save and taken out once the server has them, so a lost signal, a sign out or the app closing never loses them. They are kept under the person signed in, so on a shared house phone nobody else sees or sends them. The report screen tries again every 20 seconds and when the app comes back to the front; the reports list tries when it opens and every 30 seconds while some are waiting. Reopening the report puts them back on top and sends them. Answers for a report that has since been sent or can't be found are dropped, and so is anything kept longer than a week. In the browser they are kept in memory only, like the session, so they last until the tab closes.
6. Network errors, timeouts and rejected answers each get their own message. Nothing fails silently.
7. Recordings stop by themselves at 10 minutes. The app asks the server to take the recording and process it in the background (`Prefer: respond-async`), so a weak signal only has to last for the upload. While the server works the panel says the answers are being filled in, and the app checks every 3 seconds until it is done or failed, riding out a dropped signal. It gives up after 6 minutes; the server itself calls a recording timed out after 5. The recording stays on the phone until the answers are in, so if sending or processing fails Try again resends it, without recording again. If the phone lost touch while the server was working, Try again checks on that same recording instead of sending it twice. Leaving the report stops the checks; the server still fills the answers and they show when the report opens again. Anything typed while a recording is processed stays on screen over the recording's answers and is saved next.
8. Typed answers are saved before a recording is sent, so the recording never overwrites them.
9. The supervisor's review list asks the server for a count each minute, only while it is on screen and the app is in front, and fetches the full list again only when that count changes. The check does not count as activity, so it never keeps an idle session signed in.
10. Every time is on the house clock in New Jersey, whatever time zone the phone is set to: Today, Yesterday, Tomorrow and Now, the times on shifts and reports, and when a report was saved or sent. Typed times go to the server as typed, with no zone, and only the server turns them into instants, so a phone left on another zone can't move a shift or a guardian call by hours.

## Not in this build yet

1. Microsoft Entra sign in, for agencies that want it. Email and password works without it.
2. Witnesses and the "who else was notified" list. The API accepts them; the form does not ask yet.

## Layout

```
App.tsx                 providers and navigation
app.json                name, icons, launch screen, bundle ID, permissions
eas.json                build and submit profiles for TestFlight and Google Play
scripts/icons.py        draws the app icons and the launch screen mark
scripts/check-build-env.js  stops a store build with no https API address
src/api/                typed client and response types (mirror aideiq-api)
src/houseTime.ts        the house clock: today, now, and times as typed for the API
src/auth/               session, idle sign out, token storage, which house after the password
src/report/questions.ts plain questions, incident types, time helpers
src/report/WhenInput    date and time entry
src/report/RecordPanel  record, send, retry, and the result message
src/report/recording.ts recording format per platform and upload
src/report/processing.ts waiting for a recording processed in the background
src/report/diff.ts      what changed since the last save
src/report/unsent.ts    answers kept on the device until the server has them
src/review/alerts.ts    new report checks and how loud a suggested level is
src/review/dddCodes.ts  Circular #14 codes (a copy of the API's), which fit each incident type, level checks
src/review/CodePicker   the code list on the review screen
src/review/useEvery.ts  a timer that pauses in the background
src/review/history.ts   which sends answered a send back, and each answer in plain words
src/review/StaffChanges what staff changed after a send back, on the review screen
src/review/audit.ts     the audit trail in plain words, newest first, repeats folded
src/review/WhoOpened    who opened the report, on the review screen
src/review/pilot.ts     the pilot numbers in plain words
src/shifts/times.ts     shift times, overnights and day labels
src/shifts/who.ts       who can be put on a shift, and what their shift lets them do
src/staff/newStaff.ts   add staff form checks
src/staff/TemporaryPassword  the one time password view, and keeping it on screen
src/screens/            one file per screen
src/ui/                 buttons, fields, choices, notices, lists
src/ui/voice.tsx        the voice drawing and the live waveform
src/theme.ts            colours, spacing, type sizes
```

## Testing in a browser

`../e2e/staff_flow.py` types a full report. `../e2e/supervisor_flow.py` then picks codes from the list, checks the warning for a level below the code's, approves one, sends one back, and fills in a missing guardian call. `../e2e/voice_flow.py` records with Chrome's fake microphone against an API pointed at `../e2e/fake-azure.mjs`, a local stand in that answers in Azure's documented format and takes 4 seconds over speech (`node fake-azure.mjs 4100 <ms>` to change it). It checks the upload is answered 202, that the app says it is filling in the answers while it checks on the recording, and that the answers arrive. It is for tests only; the API has no pretend mode. `../e2e/shifts_flow.py` ends a shift, checks that person is kept out, adds one back, then adds, changes and removes a shift for tomorrow; run it on a fresh seed with the API's `SHIFT_GRACE_MINUTES=0` so an ended shift locks staff out at once. `../e2e/staff_accounts_flow.py` adds a staff member, reads the password off the screen, checks they are kept out until the supervisor gives them a shift, then signs them in; run it on a fresh seed. `../e2e/staff_password_flow.py` locks a staff account with wrong passwords, unlocks it as the supervisor, then resets the password and signs in with the new one; also on a fresh seed. `../e2e/review_alerts_flow.py` leaves the supervisor's list open while staff send an A+ report, and checks it appears within a minute marked New; on a fresh seed, and it takes just over a minute. `../e2e/history_flow.py` sends a report back, has staff change one answer and add another, and checks the review screen lists exactly those two, before and after, under the note; on a fresh seed. `../e2e/audit_flow.py` opens a made up report as the supervisor and checks "Who opened this" names staff starting and sending it and this look, newest first, then approves it and checks a PDF download shows up in the list without leaving the screen; on a fresh seed. `../e2e/offline_flow.py` takes the browser offline while staff type, checks the answers stay on screen and reach the server once it's back, first with the report open and then from the list; on a fresh seed. `../e2e/pilot_numbers_flow.py` sends two made up reports, sends one back and has staff send it again, then checks the card on the review list and the pilot numbers screen say two sent and one sent back, for 30 and for 90 days; on a fresh seed. `../e2e/timezone_flow.py` runs the browser on Kolkata time, then adds tomorrow's 7 to 3 as the supervisor and has staff tap Now and type a guardian call, and checks the database and the API hold each one at that time in New Jersey; on a fresh seed, with the API's database in `DATABASE_URL`. `npm test` also runs the time helpers and the Now button with the phone set to Los Angeles, Kolkata, UTC and New York (`test-support/phoneZoneEnvironment.js`). `../e2e/houses_flow.py` adds a second made up house with one client, links Demo DSP Two to it and moves their shift there, then checks a one house account is never asked, the house without a shift is refused on the picker, and signing in to the other shows its client and its name on each screen; on a fresh seed, with the API's database in `DATABASE_URL` since it sets the house up with `psql`.
