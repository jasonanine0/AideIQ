# AideIQ backlog

Small, real improvements, each sized to one day. Work top to bottom. When one is done, tick it and add the date and commit, like this: `- [x] Item (2026-12-07, a1b2c3d)`.

Rules for every item: it must change real behaviour or real docs, come with tests where there is code, keep every existing test passing, and contain no client data. If an item turns out bigger than a day, split it here and do the first part.

## Up next

- [ ] Retention setting: delete reports older than the agency's chosen period, with a dry run mode first.
- [ ] EAS build configuration for TestFlight and Google Play internal testing, with the steps in the mobile README.
- [ ] Azure deployment guide: App Service, Azure Database for PostgreSQL, Key Vault for secrets, US region, written as a runbook in docs.
- [ ] Accessibility pass: screen reader labels on every control, checked with the browser tests, and larger text support.
- [ ] Spanish version of the staff screens, with the language picked from the phone's setting.
- [ ] Microsoft Entra sign in as an option for agencies on Microsoft 365, tested end to end.
- [ ] Sign a person out everywhere when their password is reset or their account removed, so a sign in from before the reset stops working (tokens last up to 13 hours today).

## Done

- [x] Audit log viewer for supervisors, part 2: a "Who opened this" card on the review screen, newest first, repeats by the same person folded into one line, refreshed after a PDF download, from `GET /reports/:id/audit`, with a browser test (`e2e/audit_flow.py`). (2026-12-24, 819147f)
- [x] Audit log viewer for supervisors, part 1: `GET /reports/:id/audit` lists who opened, edited, sent, approved or exported a report and when, for supervisors of its house (API). (2026-12-23, a995a01)
- [x] Structured logs: one JSON line per event with a request id (`X-Request-Id`), the route as written instead of the address, and errors by name and code only, never their message (`src/log.ts`). A test takes a report from sign in to PDF, recordings that fail included, and fails if anything typed or said reaches the log or the console. (2026-12-22, 69d94ff)
- [x] Time handling: the phone sends shift times and the guardian call as typed (`2026-12-21T14:30`, no zone) and only the API turns them into instants, on a New Jersey clock (`src/houseTime.ts`); Today, Now and every time shown on the phone are New Jersey time too. Tested with the phone on four zones, the server on another, and a browser test on Kolkata time. (2026-12-21, e3d1eba)
- [x] Pilot numbers screen for supervisors: average and middle minutes from report start to first send, and the share of reports sent back at least once, for the last 30 or 90 days (`GET /reports/pilot-numbers`, a card on the review list and its own screen, with a browser test). (2026-12-20, 030170e)
- [x] Plain columns for non identifying fields: incident type (only from the fixed list, anything else counted as Other), incident date and Circular #14 code are written with every report and filled in for older reports at start up; house, status, levels and times were already plain. (2026-12-19, f398c15)
- [x] Staff who work in more than one house, part 3: on the phone, ask which house after the password when there is more than one, show the house name on every screen, with a browser test. (2026-12-18, 86d3f9b)
- [x] Staff who work in more than one house, part 2: a shift names its house, sign in to a house needs a shift there, and a supervisor can schedule staff linked to their house (API and app). (2026-12-17, a4f4624)
- [x] Staff who work in more than one house, part 1: a `user_residences` link table, sign in picks one of the person's houses, and the location check, clients and reports use that house; `npm run user:house` to link and unlink (API). (2026-12-16, bd7743f)
- [x] Background processing for recordings, part 2: the app sends `Prefer: respond-async`, shows that the recording is being processed, checks `GET /reports/:id/recordings/:recordingId` until it is done or failed, keeps the recording on the phone until then, with the voice browser test updated. (2026-12-15, e7f0327)
- [x] Background processing for recordings, part 1: with `Prefer: respond-async`, `POST /reports/:id/recording` answers 202 at once and processes in the background, and `GET /reports/:id/recordings/:recordingId` gives the result (API). (2026-12-14, d5e11df)
- [x] Offline drafts on the phone: keep typed answers on the device when saving fails, and send them when the connection comes back. (2026-12-13, bac7a52)
- [x] Report history, part 2: on the review screen, show what staff changed since the send back (each answer before and after, and the note they were answering), from `GET /reports/:id/history`, with a browser test. (2026-12-12, 23b170d)
- [x] Report history, part 1: keep an encrypted copy of the report at each send and send back, and `GET /reports/:id/history` for what staff changed after a send back (API). (2026-12-11, b692879)
- [x] DDD code picklist: a list of Circular #14 incident codes filtered by incident type, replacing free text. Check the codes against the official DC14 PDF and cite it in the code. (2026-12-10, 7e168e0)
- [x] Alert the supervisor when a report is sent: a badge count on the review list that refreshes every minute while the app is open, and louder styling for A+ and A suggestions. (2026-12-09, 7d97f93)
- [x] Supervisor can reset a staff member's password and unlock a locked account, with both written to the audit log (API and app). (2026-12-08, fae9ef1)
- [x] Supervisor screen to add a staff account and show the temporary password once (API and app), replacing the command line for day to day use. (2026-12-07, 5507e67)
- [x] Supervisor screen to add, change and remove staff shifts for their house (API and app), so staff can sign in without the seed script. (2026-12-06, dc58966)
