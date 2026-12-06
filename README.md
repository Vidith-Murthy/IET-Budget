# IET NITK Budget Hub

A secure budget ledger for IET NITK. It tracks the institution-wide FY 2026–27 budget, allocation to Cipher, Rovisp, Torsion and Venture, event-level planned budgets and actual expense-item spending, and each event's funding status: **Event Approved**, **Bills submitted** or **Reimbursed**.

## Username and password access

The workspace supports an administrator, an optional read-only viewer, and one account for each SIG. Account passwords are stored in Neon as unique-salt scrypt hashes, never as plaintext; admins can review account roles and reset passwords from the **Accounts** page, but cannot view existing passwords. Resetting a password invalidates that account's active sessions. `IET_SESSION_SECRET` remains a private server environment variable used to sign HTTP-only session cookies; all write permissions are enforced by the server.

## Neon PostgreSQL setup

Budget totals, SIG allocations, events and expense items are stored in Neon PostgreSQL. XAMPP/MySQL is not required for this budget database. The app creates its tables and initial illustrative ledger on first use.

1. In the Neon Console, open your project and choose **Connect**. Copy the PostgreSQL connection string, preferably the pooled connection string, and keep it private. Use the URL containing the Neon host and `sslmode=require`.
2. For local development, copy `.env.example` to `.env` and set `NEON_DATABASE_URL` to that connection string. Do not put the Neon URL in frontend code or commit `.env`.
3. Generate and set `IET_SESSION_SECRET` to a random value of at least 32 characters. For the one-time account import, set `IET_ADMIN_USERNAME` and `IET_ADMIN_PASSWORD` (rotate any previously shared password first). Optionally set both `IET_VIEWER_USERNAME` and `IET_VIEWER_PASSWORD`. Four SIG accounts are created automatically with usernames `cipher`, `rovisp`, `torsion`, and `venture`; you can override the usernames and/or set passwords with the matching `IET_CIPHER_*`, `IET_ROVISP_*`, `IET_TORSION_*`, and `IET_VENTURE_*` variables. Any SIG passwords not provided are generated and printed once by the bootstrap command.
4. Install dependencies with `pnpm install`, then run `pnpm accounts:bootstrap` once. The command refuses to overwrite an existing account table and inserts only salted password hashes into Neon. Save the generated SIG credentials and share them securely with their teams.
5. After a successful import, remove all `IET_ADMIN_*`, `IET_VIEWER_*`, and `IET_<SIG>_*` username/password variables from `.env` and hosting settings. Keep `NEON_DATABASE_URL` and `IET_SESSION_SECRET`. Rotate any credentials that have been shared or exposed.
6. On Windows PowerShell, start the server with:
   ```powershell
   $env:NODE_ENV = "development"
   pnpm exec tsx watch server/_core/index.ts
   ```
   On macOS/Linux, use `pnpm dev`.
7. Open `http://localhost:3000`. Admins can manage budgets, create/edit events, and approve SIG submissions. A SIG account can submit and edit/delete only its own pending events; approving an event locks it for the SIG. SIG accounts cannot record actual spending. The viewer can only read the workspace.

For the hosted Webdev project, configure `NEON_DATABASE_URL` as a server-side project secret. Never expose it to the client. The connection string and administrator credentials are not included in the source ZIP.

**Existing data is not automatically copied from MySQL/XAMPP into Neon.** If you have created real budgets in the old database, export and migrate that data before switching the connection string. The starter budget figures and events seeded into a new empty Neon database are illustrations, not IET-approved figures.

## Deploying on Vercel

The root `index.ts` exports the Express application for Vercel Functions. The Vite build writes static assets to the root `public/` directory, which Vercel serves through its CDN. The `vercel.json` rewrite maps `/` to the generated `index.html`; API requests continue to the Express function. The `public/` directory is generated during the build and should not be committed.

1. Push the project to a Git provider and import it in Vercel, using the repository root as the project root.
2. Select the **Express** framework preset. Use `pnpm build` as the build command; leave the output directory unset so Vercel can deploy the Express function and the generated `public/` assets together.
3. Run `pnpm accounts:bootstrap` locally once against the production Neon database, using temporary account variables in your local `.env`. Store the generated SIG credentials securely, then remove all account username/password variables from local and Vercel settings. In Vercel, keep only `NEON_DATABASE_URL` and `IET_SESSION_SECRET` as application secrets.
4. Deploy, then verify the app and `https://<deployment-domain>/api/health`.

Vercel's Express runtime serves files from `public/` as static assets; the Express `serveStatic` middleware is retained for running the production build outside Vercel.

## Budget rules

SIG allocations cannot sum above the IET-wide total or be reduced below actual spending. Each event's expense-item budgets must add up exactly to its planned event budget. Planned event budgets may exceed remaining SIG allocation, but actual spending across the SIG's events cannot exceed its allocation. Actual spend is tracked separately for each item and may differ from its planned budget. The dashboard's remaining balance is based on actual spend, not planned event budgets. Signed-in users can export the event ledger to CSV.

SIG event submissions use an `approval_status` separate from the funding status. Existing events and admin-created events are approved by default. New SIG events remain pending until an administrator approves them; SIG users may edit or delete only their own pending submissions. After admin approval, only administrators can edit or delete the event.

## Source areas

- `client/src/pages/Home.tsx`: sign-in screen, role-aware dashboards, event creation/editing and funding pipeline.
- `client/src/index.css`: responsive workspace theme and credential/access styling.
- `server/_core/iet.ts`: credential auth, Neon/PostgreSQL bootstrap and protected budget API.
- `server/_core/index.ts`: Express runtime and IET API mounting.
- `client/public/manus-routes.json`: website route manifest.
