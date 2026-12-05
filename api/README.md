# AideIQ API

Backend for ReportRight, AideIQ's voice incident reporting. This is build step 1 from the pilot plan: the server, logins, roles and database. Speech, AI extraction, PDF export and the mobile app come next.

## Run it locally

You need Node 20+ and Postgres 14+.

```bash
npm install
cp .env.example .env        # fill in DATA_ENCRYPTION_KEY
createdb aideiq_dev
npm run seed                # made up agency, house, 3 users, 2 clients
npm run dev
```

Get a demo token, then call the API with it:

```bash
curl -s localhost:4000/dev/token -H 'content-type: application/json' -d '{"user_id":"<id from seed output>"}'
curl -s localhost:4000/reports -H 'authorization: Bearer <token>'
```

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
| Staff can only log in during a scheduled shift (plus `SHIFT_GRACE_MINUTES`) | `src/auth/middleware.ts` |
| Staff see their own drafts and returned reports, nothing else | `canView` in `src/reports/routes.ts` |
| Once submitted, a report disappears from the staff view | same |
| Supervisors see their own house only, never drafts | same |
| Submit is refused until required fields are filled, and lists what is missing | `src/reports/fields.ts` |
| Approval also needs a Circular #14 code and when and how the guardian was told; levels are A+, A or B | `missingForApproval` |
| Warns if the guardian was not told by phone or in person within two hours (Komninos' Law) | `complianceWarnings` |
| Supervisors can edit fields, not the original transcript | `PATCH /reports/:id` |
| Approved reports cannot change, even by direct SQL | database trigger |
| Report fields, transcripts and return reasons are AES-256-GCM encrypted before storage | `src/crypto.ts` |
| Every create, view, edit, submit, return and approve is logged | `audit_log`, append only by trigger |
| Reports you may not see return 404, not 403, so their existence is never confirmed | `lockVisible` |
| Logs never contain request bodies or report contents | `src/errors.ts` |
| Dev logins are refused when `NODE_ENV=production` | `src/config.ts` |

## Endpoints

| Method | Path | Who | What |
|---|---|---|---|
| GET | `/health` | anyone | database check |
| GET | `/me` | signed in | current user |
| POST | `/reports` | staff | new draft `{ client_id, fields?, transcript? }` |
| GET | `/reports?status=` | signed in | list what you are allowed to see |
| GET | `/reports/:id` | signed in | one report |
| PATCH | `/reports/:id` | owner or supervisor | merge `fields`, staff may set `transcript` |
| POST | `/reports/:id/submit` | staff | send to supervisor |
| POST | `/reports/:id/return` | supervisor | send back `{ reason }` |
| POST | `/reports/:id/approve` | supervisor | lock it `{ confirmed_level }` |
| POST | `/dev/token` | dev mode only | token for a seeded user |

## Before real client data

1. Switch `AUTH_MODE=entra` and set `ENTRA_TENANT_ID` and `ENTRA_AUDIENCE`. Link each user's Entra object ID in `users.entra_oid`.
2. Keep `DATA_ENCRYPTION_KEY` in Azure Key Vault, not in a file.
3. Check the levels and codes in `src/reports/fields.ts` against the current edition of NJ DDD Circular #14.
4. Finish the compliance checklist in the pilot plan.
