# AideIQ mobile

The staff side of ReportRight: start an incident report, answer the questions, send it to the supervisor. React Native with Expo, TypeScript throughout. Talks to `aideiq-api`.

## Run it

Start the API first (see `aideiq-api/README.md`), seeded with demo data, and add the web origin to its `CORS_ORIGINS` if you use the browser.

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
| Sign in | Lists demo users from an API running in dev mode. Shows why you were signed out: idle, expired, or off shift. |
| Incident reports | Reports sent back to you, with the supervisor's reason, then your drafts. Submitted reports are not shown. |
| Who was involved? | Clients in your own house, by initials and agency ID. |
| Incident report | When, what happened, what you did, injury, guardian. Saves automatically about a second after you stop typing, and again when you leave. Tapping Send lists any unanswered questions in plain words instead of sending. Warns when the guardian has not been told within 2 hours. |
| Sent | Confirmation and a reference number. |

## How it behaves

1. Signs out after 5 minutes with no touches or key presses, including time in the background.
2. On a phone the session token is kept in the device keychain. In the browser it is kept in memory only, so closing the tab signs you out.
3. Only changed answers are sent to the server. Clearing an answer clears it on the server too.
4. If a save fails, the footer says so and Send will not submit stale answers.
5. Network errors, timeouts and rejected answers each get their own message. Nothing fails silently.

## Not in this build yet

1. Voice recording and transcription (build step 2). Staff can use the phone keyboard's dictation button in any text box meanwhile.
2. Microsoft Entra sign in. Against a server not in dev mode, the sign in screen says so rather than showing a button that does nothing.
3. Supervisor review. A supervisor who signs in is told this plainly.
4. Witnesses and the "who else was notified" list. The API accepts them; the form does not ask yet.

## Layout

```
App.tsx                 providers and navigation
src/api/                typed client and response types (mirror aideiq-api)
src/auth/               session, idle sign out, token storage
src/report/questions.ts plain questions, incident types, time helpers
src/report/WhenInput    date and time entry
src/report/diff.ts      what changed since the last save
src/screens/            one file per screen
src/ui/                 buttons, fields, choices, notices, lists
src/theme.ts            colours, spacing, type sizes
```
