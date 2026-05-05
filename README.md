# LocalHelp

Neighborhood marketplace where residents post jobs and contractors submit public estimates. Personal info stays hidden until the poster awards a contractor.

## Privacy & safety model

- **Posters are anonymous.** Public posts show only `@handle` + neighborhood + ZIP. Email, phone, full name, and street address are never returned by public endpoints.
- **Auto-redaction.** Job descriptions and estimate notes are scrubbed for phone numbers, emails, and street addresses on submit (defense-in-depth even if a user pastes contact info).
- **Estimates are public.** Anyone can browse the low/high range so neighbors learn fair pricing.
- **Contact reveal is gated.** Only when the poster awards a specific contractor does that contractor see the poster's full name / email / phone — and no one else.
- **Contractor verification.** Contractors must be `id_verified` before submitting estimates. Verification is a manual flag flipped by an admin (hook up Stripe Identity, Persona, or Onfido later).
- **Trust signals.** Contractor cards show ID-verified badge, average rating, and review count. Reviews can only be left by the poster who awarded the job.
- **Reporting.** Any logged-in user can report a job, estimate, or user. Reports go to a moderator queue.
- **Auth & infra.** Bcrypt password hashing (cost 12), session cookies (`httpOnly`, `sameSite=lax`, `secure` in prod), Helmet CSP, per-route + global rate limits, parameterized SQL.

## Stack

- Node.js + Express
- PostgreSQL (sessions stored in `session` table via `connect-pg-simple`)
- Static frontend: vanilla HTML/CSS/JS in `public/`

## Local setup

```bash
npm install
cp .env.example .env       # then edit DATABASE_URL + SESSION_SECRET
npm run migrate
npm start
```

Visit http://localhost:3000.

## Project layout

```
server.js              Express entry
db/
  schema.sql           Tables, indexes, constraints
  pool.js              pg Pool
  migrate.js           Apply schema.sql
routes/
  auth.js              Signup, login, logout, /me
  jobs.js              List, post, award, estimates
  safety.js            Reports, reviews, contractor profiles
middleware/
  guards.js            requireAuth, requireRole, requireVerifiedContractor
public/                Static HTML/CSS/JS
```

## Deploying to Railway

This repo follows the same pattern as your other Railway apps. Add a `DATABASE_URL` (Postgres plugin) and `SESSION_SECRET` env var, then deploy. `npm run migrate` should be run once after the database is provisioned.

## What's intentionally not in this MVP

- Email verification flow (only the boolean column exists; wire SendGrid/Postmark later).
- ID verification provider integration (column exists, flip via admin tool).
- In-app messaging (intentionally absent — contact reveal is the only path to off-platform contact, which removes a common scam vector).
- Photo uploads (add S3 / Cloudflare R2 + image moderation before enabling).
- Payments / escrow.
