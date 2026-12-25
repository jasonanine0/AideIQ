# AideIQ API

Backend for ReportRight, AideIQ's voice incident reporting: logins, roles, shift windows, encrypted reports, the audit log, and voice recording. PDF export of approved reports is in. Microsoft sign in comes next.

## Run it locally

You need Node 20+ and Postgres 14+.

```bash
npm install
cp .env.example .env        # fill in DATA_ENCRYPTION_KEY
createdb aideiq_dev
npm run seed                # made up agency, house, 3 users, 2 clients
npm run dev
```

The seed prints three demo accounts that share the password `aideiq-demo-2026`, and gives both demo staff a 12 hour shift starting two hours ago. After that, the supervisor adds staff and shifts from the app. Sign in with one:

```bash
curl -s localhost:4000/auth/login -H 'content-type: application/json' -d '{"email":"dsp1@demo.aideiq.app","password":"aideiq-demo-2026"}'
```

Or get a demo token by user id:

```bash
curl -s localhost:4000/dev/token -H 'content-type: application/json' -d '{"user_id":"<id from seed output>"}'
curl -s localhost:4000/reports -H 'authorization: Bearer <token>'
```

## Voice

Staff record what happened in their own words. Voice has two halves, each picked by its own setting: a transcriber turns the audio into text, and a writer turns the text into the report answers as strict JSON. Today Azure is the one choice for each: Azure AI Speech (fast transcription) transcribes, and Azure OpenAI writes.

| Setting | Choices | Needs |
|---|---|---|
| `VOICE_TRANSCRIBER` | `azure` | `AZURE_SPEECH_ENDPOINT`, `AZURE_SPEECH_KEY` |
| `VOICE_WRITER` | `azure` | `AZURE_OPENAI_ENDPOINT`, `AZURE_OPENAI_KEY`, `AZURE_OPENAI_DEPLOYMENT` |

A half left unset is Azure when any of its Azure settings are given, so setting the five Azure values alone turns voice on, as before. Leave both halves and all five out to run without voice; the app then hides the record button. The API refuses to start with only one half, or with a half missing a setting it needs, so voice never switches off by accident.

```
AZURE_SPEECH_ENDPOINT=https://<speech resource>.cognitiveservices.azure.com
AZURE_SPEECH_KEY=...
AZURE_OPENAI_ENDPOINT=https://<openai resource>.openai.azure.com
AZURE_OPENAI_KEY=...
AZURE_OPENAI_DEPLOYMENT=<deployment name, for example gpt-4.1-mini>
```

The deployment must support structured outputs (gpt-4o, gpt-4.1 and newer do).

| Rule | Where |
|---|---|
| Every answer from a recording must come with a quote, and the quote must appear word for word in the transcript, checked in code with no second AI call. No quote, no answer. Staff and supervisors see the quote under the answer. | `src/voice/evidence.ts`, `toFields` |
| A quote is dropped as soon as a person edits that answer, so it never vouches for words the recording didn't say. | `PATCH /reports/:id` |
| A recording only fills questions that are still blank. It never overwrites an answer staff typed. | `fillBlanks` in `src/voice/extract.ts` |
| Every value the model returns goes through the same validation as typed answers. Bad values are dropped, not fixed. | `toFields` |
| Whichever writer is chosen, its answers go through the same quote check and validation. The report routes only know a transcriber and a writer, never a provider. | `src/voice/service.ts`, `src/voice/pick.ts` |
| The model is told to return null for anything not said, and never to guess. | `extractionPrompt` |
| The suggested level is only a suggestion. The supervisor confirms it on approval. | `suggested_level` |
| Audio is never stored. It lives in memory until it has been processed, then it is dropped. The transcript is encrypted like everything else. | `POST /reports/:id/recording` |
| A recording processed in the background keeps only its outcome: which questions it filled, or an error code. Never the audio, the transcript or an answer. Only the person who sent it can check on it, and one still processing after five minutes is reported as failed so the app stops waiting. | `recordings`, `GET /reports/:id/recordings/:recordingId` |
| If the transcriber or the writer fails, the report is left unchanged and the error says which half (`stage` is `transcribe` or `extract`, by which call failed). The writer is never called after the transcriber fails. There is no pretend transcript. | same |
| Access is checked before any audio is sent to a transcriber. | same |

## Tests

The tests run against a real, empty Postgres database. They wipe it first.

```bash
createdb aideiq_test
TEST_DATABASE_URL=postgres://localhost/aideiq_test npm test
npm run typecheck
```

## What the rules are

| Rule | Where it is enforced |
|---|---|
| Staff only file reports for clients in their own house | `POST /reports` |
| Staff can only log in during a scheduled shift (plus `SHIFT_GRACE_MINUTES`) at the house they signed in to. A shift at one house never opens another | `src/auth/middleware.ts` |
| Supervisors add staff accounts to their own house only, never supervisors and never in another house. The temporary password is in the one response that creates it (sent `no-store`) and only its hash is kept. A used email is refused whatever its case. Off when `AUTH_MODE=entra`. | `src/staff/routes.ts` |
| Supervisors can reset the password of, or unlock, active staff in their own house only, never a supervisor. A reset shows the new temporary password once (sent `no-store`), keeps only its hash, and also lifts any lock. Unlocking keeps the person's password and gives back a full five tries. Both are off when `AUTH_MODE=entra`. | `src/staff/routes.ts` |
| Every shift is at one house. Supervisors add, change and remove shifts at their own house only, for active staff set up to work there, including staff from another house who cover it. A shift at another house, even for the same person, is that house's supervisor's. Overlapping shifts, at any house, shifts over 24 hours or more than 90 days ahead are refused. The database refuses a shift at a house the person isn't set up for, and puts one saved without a house at their home house. | `src/shifts/routes.ts`, `shifts_house` trigger |
| A shift that has ended never changes. Once a shift starts only its end can move, and removing it ends it now instead of erasing it. | same |
| Staff can only use the app within a set distance of their house, once a supervisor sets its location. The phone's location is checked on each request and never stored. | `src/auth/geofence.ts` |
| Staff who work at more than one house pick one at sign in, from the houses they are set up for (`user_residences`). The location check, clients and new reports all go by that house. Leaving it out means their home house. A house is offered only after the right password, so sign in can't be used to learn who works where, and taking someone off a house stops that sign in on its next request. Only houses in their own agency can be added, and the home house, whose supervisor manages the account, can never be removed. | `src/auth/middleware.ts`, `src/auth/routes.ts`, `src/staff/houses.ts` |
| Staff see their own drafts and returned reports, nothing else, and only while signed in to the house the report is about | `canView` in `src/reports/routes.ts` |
| Once submitted, a report disappears from the staff view | same |
| Supervisors see their own house only, never drafts | same |
| Submit is refused until required fields are filled, and lists what is missing | `src/reports/fields.ts` |
| Approval also needs a Circular #14 code and when and how the guardian was told; levels are A+, A or B | `missingForApproval` |
| The code must be one of the 81 community codes in Appendix C of Circular #14, listed with their levels in `src/reports/dddCodes.ts`. Anything else is refused, and a code saved before the list existed counts as missing until one is picked. The PDF prints the code with a short plain label. | `src/reports/dddCodes.ts` |
| Warns if the guardian was not told by phone or in person within two hours (Komninos' Law) | `complianceWarnings` |
| Supervisors can edit fields, not the original transcript | `PATCH /reports/:id` |
| Approved reports cannot change, even by direct SQL | database trigger |
| Each send and each send back keeps an encrypted copy of the report, and of the send back's note. A send is compared with the send back before it, so what a supervisor filled in while reviewing never shows as a staff change. The copies can only be added to, never changed or deleted. History starts from this release: reports sent earlier show only later sends. | `report_versions`, `src/reports/history.ts` |
| Report fields, transcripts and return reasons are AES-256-GCM encrypted before storage | `src/crypto.ts` |
| So counts need no key, a few answers that never say who was involved are also kept in plain columns: the incident type, the incident date and the Circular #14 code. The type is copied only when it is one of the fixed list staff pick from, anything else is counted as `Other`, and a code off the list is left out, so free text never reaches a plain column. The house, status, levels and send and approval times were already plain. Reports saved before this release are filled in when the API starts. An approved report's summary can be filled that one time and is locked like the rest after | `src/reports/summary.ts`, `reports_lock_approved` |
| Every create, view, history view, audit trail view, edit, submit, return and approve is logged, and so is every shift change, every staff account added, every password reset and every unlock, naming who it was about | `audit_log`, append only by trigger |
| Reports you may not see return 404, not 403, so their existence is never confirmed | `lockVisible` |
| Times are sent as typed, `2026-12-21T14:30` with no zone, and read on a New Jersey clock here, so a phone set to another time zone can't move them. They are stored as UTC instants and sent back that way. A time the clocks skip in spring (2:30 on the night they go forward) is refused; when they go back, 1:30 means the first one. Instants with a zone are still taken as they are. This covers shift times, the guardian call and other notifications; the incident date and time stay as typed | `src/houseTime.ts` |
| Logs are one JSON object per line, and never contain request bodies, query strings, report contents, transcripts, notes, names, emails or passwords. Each request gets an id, sent back in `X-Request-Id` (one passed in is kept if it looks like an id), and one line when it ends: method, the route as written (`/reports/:id`, never the address), status, time taken and the user's id and role. Errors log only their name and code, never their message, and the voice steps log which questions were dropped, never what was said. A test drives a whole report through and fails if anything typed or said shows up | `src/log.ts`, `src/errors.ts`, `test/log.test.ts` |
| The pilot numbers are worked out from status, times and the kind of each saved send and send back, never from what a report says, and name no report or client. Reports sent before history was kept count from their latest send, and as sent back only while they are still with staff | `src/reports/pilotNumbers.ts` |
| Only approved reports can be exported, and every export is in the audit log | `GET /reports/:id/pdf` |
| Dev logins are refused when `NODE_ENV=production` | `src/config.ts` |

## Endpoints

| Method | Path | Who | What |
|---|---|---|---|
| GET | `/health` | anyone | database check |
| POST | `/auth/login` | anyone | `{ email, password, residence_id? }`; returns `{ token, residence_id, residences }`, the house signed in to and every house the person may pick; 403 `not_your_house` |
| GET | `/me` | signed in | current user, the house signed in to and `residences` (every house they may pick, home first), whether voice is on, the shift grace minutes, and whether password sign in is on |
| GET | `/clients` | signed in | clients in your house |
| GET | `/staff` | supervisor | staff in your house with email, `active` and `locked`, removed accounts last |
| POST | `/staff` | supervisor | add a staff account `{ display_name, email }`; returns it with `temporary_password`, shown this once; 409 `email_taken` |
| POST | `/staff/:id/password` | supervisor | reset a staff password; returns the account with a new `temporary_password`, shown this once; 409 `account_removed` or `no_email` |
| POST | `/staff/:id/unlock` | supervisor | lift a lock from too many wrong passwords; returns the account; 409 `account_removed` |
| GET | `/residence` | supervisor | your house, its location and radius |
| PUT | `/residence/location` | supervisor | set the house location from where you stand `{ latitude, longitude, accuracy_m, radius_m }` |
| DELETE | `/residence/location` | supervisor | turn the location check off |
| GET | `/shifts?days=14` | supervisor | shifts at your house that haven't ended and start within `days` (up to 90), soonest first, each with `residence_id` and `house_name` |
| GET | `/shifts/staff` | supervisor | `{ staff }`: who can be put on a shift at your house, your own staff first, then staff who cover it from another house, with that house in `home_house` (null for your own) |
| POST | `/shifts` | supervisor | add a shift at your house `{ user_id, starts_at, ends_at }`, each as typed on the house clock (`2026-12-21T23:00`, an overnight's end with the next day's date) or ISO 8601 with an offset; 409 `overlap` names the shift in the way and its house |
| PATCH | `/shifts/:id` | supervisor | change `{ starts_at?, ends_at? }`; only the end once it has started |
| DELETE | `/shifts/:id` | supervisor | remove a shift that hasn't started, or end one under way now |
| POST | `/reports` | staff | new draft `{ client_id, fields?, transcript? }` |
| GET | `/reports?status=` | signed in | list what you are allowed to see |
| GET | `/reports/waiting` | supervisor | `{ waiting, suggested_a_plus, suggested_a, latest_submitted_at }` for your house: counts only, no report contents, so the app can poll it each minute |
| GET | `/reports/pilot-numbers?days=30` | supervisor | the pilot numbers for your house over the last `days` (1 to 90): `{ days, since, until, sent, average_minutes_to_send, median_minutes_to_send, sent_back, sent_back_share }`. Each report counts once, by when it was first sent; minutes run from starting the report to that first send, and `sent_back` counts reports sent back at least once. Counts and times only, from plain columns, so nothing is decrypted and it isn't in the audit log. The minutes and share are null when nothing was sent |
| GET | `/reports/:id` | signed in | one report |
| GET | `/reports/:id/history` | supervisor | `{ sends }`: each time staff sent the report, and for a send after a send back, the note it answers (`sent_back`), the answers staff changed since (`changed`, each `{ field, before, after }`, null for no answer) and whether the transcript changed |
| GET | `/reports/:id/audit` | supervisor | `{ events }`: every action on the report from the audit log, oldest first, each `{ at, action, by: { id, name, role } }`. Opening the report, editing it, recording, sending, sending back, approving, exporting and looking at its history or this trail all show. The look is logged before the list is read, so it ends with you. The address an action came from isn't sent |
| PATCH | `/reports/:id` | owner or supervisor | merge `fields`, staff may set `transcript`; `guardian_notified_at` as typed on the house clock (`2026-12-21T14:30`) or an instant, and always sent back as an instant |
| POST | `/reports/:id/recording` | staff | audio body (`audio/wav`, `audio/aac`, `audio/webm` and others); fills blank answers, returns the report plus `filled_from_recording`. With `Prefer: respond-async` it answers 202 at once with `{ id, status }` and works in the background. The app always sends it |
| GET | `/reports/:id/recordings/:recordingId` | staff who sent it | `{ id, status, filled_from_recording, error, report }`; `status` is `processing`, `done` or `failed`, `error` is `{ code, message, stage }` (`no_speech`, `voice_failed`, `not_editable`, `timed_out`), and `report` is the updated report once done |
| POST | `/reports/:id/submit` | staff | send to supervisor |
| POST | `/reports/:id/return` | supervisor | send back `{ reason }` |
| POST | `/reports/:id/approve` | supervisor | lock it `{ confirmed_level }` |
| GET | `/reports/:id/pdf` | supervisor | the approved report as a one page PDF (more pages if the account is long), named by agency client ID and date, never initials |
| POST | `/dev/token` | dev mode only | token for a seeded user |

## Logs

The API writes one JSON line per event to standard output, so a log tool can filter on any field without parsing text. Each has `time`, `level` (`info`, `warn` or `error`), `event` and, for anything that happens during a request, `request_id`. Events:

| Event | When | Fields besides the above |
|---|---|---|
| `request` | every response | `method`, `route` (null when nothing matched), `status`, `ms`, `user_id` and `role` when signed in |
| `unhandled_error` | a 500 | `method`, `route`, `error` (its name), `code` (such as a Postgres error code) |
| `voice_failed` | the transcriber or the writer failed | `report_id`, `stage` (`transcribe` or `extract`), `provider` (such as `azure`), `reason` (a status or an error's name) |
| `voice_dropped_invalid`, `voice_dropped_unquoted` | a recording's answer was dropped | `report_id`, `questions` (which ones, comma separated) |
| `recording_failed`, `recording_outcome_not_saved` | a background recording broke | `report_id`, `recording_id`, `error` |
| `api_started`, `migrations_applied`, `summaries_filled`, `summaries_not_filled` | start up | counts, names and codes |

To follow one request, search for its id, which is also in the `X-Request-Id` header of its response.

## Sign in

Three ways, set by `AUTH_MODE`:

| Mode | Who it's for | How people sign in |
|---|---|---|
| `password` (default) | An agency without Microsoft | Work email and password, run by AideIQ |
| `entra` | An agency on Microsoft 365 | Microsoft sign in |
| `dev` | Your own machine | Email and password, plus one tap demo accounts |

Passwords are hashed with scrypt and never stored. After 5 wrong tries an account locks for 15 minutes, and each address gets 20 tries per 15 minutes across all accounts. A wrong email and a wrong password get the same answer, so the form can't be used to find accounts. Every sign in, miss and lock is in the audit log.

Supervisors add staff from the app (Staff accounts on the review list) and hand over the temporary password it shows once. From the same list they can unlock a locked account or reset a forgotten password, which shows a new temporary password once in the same way. Supervisor accounts, and staff for an agency without a supervisor set up yet, come from the command line:

```bash
npm run user:add                     # lists residences
npm run user:add -- --email jane@agency.org --name "Jane Doe" --role staff --residence <id>
```

People change their password from the app.

Staff who cover more than one house in the agency are set up from the command line for now. Supervisors can't be, since a second house would widen what they can see and approve.

```bash
npm run user:house -- --email jane@agency.org                     # their houses and the others in the agency
npm run user:house -- --email jane@agency.org --add <residence id>
npm run user:house -- --email jane@agency.org --remove <residence id>
```

The app then asks which house they are at after the password, and signs in with `residence_id` for it. They need a shift at that house. Each house's supervisor puts them on the rota there from the app. Taking someone off a house leaves any shifts they had there in place but useless, and drops them from that house's shift list.

## Before real client data

1. Set `AUTH_MODE=password` with a strong `AUTH_JWT_SECRET` (or `entra` for a Microsoft agency), and create the supervisor accounts with `npm run user:add`. Supervisors then add their own staff.
2. Keep `DATA_ENCRYPTION_KEY` in Azure Key Vault, not in a file.
3. Check the levels in `src/reports/fields.ts` and the codes in `src/reports/dddCodes.ts` against the current edition of NJ DDD Circular #14. The codes were last checked against the 2007 edition on 2026-12-10.
4. Confirm the agency's Azure subscription is covered by Microsoft's HIPAA business associate agreement before voice is used with real incidents.
5. Finish the compliance checklist in the pilot plan.
