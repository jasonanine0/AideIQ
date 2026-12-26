# AideIQ front end backlog

The app in `mobile/` and the browser demo in `demo/`. Work top to bottom, one item a day, following [DESIGN.md](DESIGN.md). When one is done, tick it and add the date and commit: `- [x] Item (2026-12-26, a1b2c3d)`.

Never change `api/` from here. If a screen needs something the API doesn't have, add it under "Needs from the API" and take the next item.

## Up next

- [ ] Supervisor home: reports first, and the most urgent one unmissable. Shifts, staff, pilot numbers and house location move behind one plain list, not four cards of the same size.
- [ ] Review screen: each answer beside the words that support it, and answers with no quote clearly told apart. Tapping a quote opens the transcript at that spot.
- [ ] The moment the answers arrive: they fill in one after another with their quotes, in under two seconds, and at once when reduced motion is on.
- [ ] Report screen: one section open at a time once a recording has filled it in, with what still needs an answer first.
- [ ] Incident type: the common ones first and the rest behind "More", so 15 buttons don't fill the screen.
- [ ] Sent screen: a clear finish, what happens next, and the time it took from start to send.
- [ ] Voice in the browser demo: a made up recording that plays through the real screens, clearly labelled as made up, for showing Beoncka and investors.
- [ ] Night mode: a dim version of every staff screen for overnight shifts, following the phone's setting.
- [ ] Empty, loading and error states on every screen, so nothing jumps and every dead end says what to do.
- [ ] Accessibility pass: screen reader labels on every control, checked with the browser tests, and larger text support.
- [ ] Tablet and computer layout for supervisors: the list beside the open report.
- [ ] Spanish version of the staff screens, with the language picked from the phone's setting.
- [ ] Shift notes screens for staff and supervisors, once the API has them, with a browser test.
- [ ] Correction rate and patterns for supervisors, once the API has them. Counts only, linked to the reports behind them.

When the list is empty, use the app from sign in to approval as each kind of user, write down the three weakest moments, add them here and fix the first.

## Needs from the API

Nothing yet.

## Done

- [x] App store setup: EAS build configuration for TestFlight and Google Play internal testing, with the steps in the mobile README. Building needs Jason's Apple and Google developer accounts, so write down exactly what he has to do. (2026-12-25, d32207a)
- [x] First pass on the look: the AideIQ mark and app icons, new colours and titles, voice first on the staff home screen, a live waveform while recording, and highlighted quotes. (2026-12-25)
