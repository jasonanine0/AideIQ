# AideIQ

Voice first incident reporting (ReportRight) for direct support professionals in New Jersey.

| Folder | What it is |
|---|---|
| `api/` | Node, Express and Postgres backend. Roles, shift windows, encrypted reports, audit log, and voice recording with the speech and writing services each picked by a setting. |
| `mobile/` | React Native (Expo) app for staff and supervisors, set up to build for TestFlight and Google Play internal testing. |
| `e2e/` | Browser tests that drive the app against a running backend. |

Each folder has its own README with run steps.

What's next lives in [docs/BACKLOG.md](docs/BACKLOG.md) for the API and [docs/FRONTEND.md](docs/FRONTEND.md) for the app, one day sized item at a time. The app's look follows [docs/DESIGN.md](docs/DESIGN.md).
