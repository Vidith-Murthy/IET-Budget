# IET NITK Budget Hub

A secure budget ledger for IET NITK. It tracks the institution-wide FY 2026–27 budget, allocation to Cipher, Rovisp, Torsion and Venture, event-level planned budgets and actual expense-item spending, and each event's funding status: **Event Approved**, **Bills submitted** or **Reimbursed**.

## Username and password access

The workspace has one administrator sign-in. Configure any non-empty username and a password on the server; usernames do not need to be email addresses. The signed, HTTP-only application cookie protects the session, and all budget and event changes are authorized by the server. HTTPS Preview sessions use `SameSite=None; Secure`.

## Neon PostgreSQL setup

Budget totals, SIG allocations, events and expense items are stored in Neon PostgreSQL. XAMPP/MySQL is not required for this budget database. The app creates its tables and initial illustrative ledger on first use.

1. In the Neon Console, open your project and choose **Connect**. Copy the PostgreSQL connection string, preferably the pooled connection string, and keep it private. Use the URL containing the Neon host and `sslmode=require`.
2. For local development, copy `.env.example` to `.env` and set `NEON_DATABASE_URL` to that connection string. Do not put the Neon URL in frontend code or commit `.env`.
3. Set `IET_ADMIN_USERNAME` to the username you want to use, `IET_ADMIN_PASSWORD` to a strong password, and `IET_SESSION_SECRET` to a random value of at least 32 characters (for example, `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`).
4. Install dependencies with `pnpm install`. On Windows PowerShell, start the server with:
   ```powershell
   $env:NODE_ENV = "development"
   pnpm exec tsx watch server/_core/index.ts
   ```
   On macOS/Linux, use `pnpm dev`.
5. Open `http://localhost:3000` and sign in with the configured username and password. From the dashboard, edit the institution-wide and SIG budgets, create events, and manage each event's budget and actual spend by expense item.

For the hosted Webdev project, configure `NEON_DATABASE_URL` as a server-side project secret. Never expose it to the client. The connection string and administrator credentials are not included in the source ZIP.

**Existing data is not automatically copied from MySQL/XAMPP into Neon.** If you have created real budgets in the old database, export and migrate that data before switching the connection string. The starter budget figures and events seeded into a new empty Neon database are illustrations, not IET-approved figures.

## Deploying on Vercel

The root `index.ts` exports the Express application for Vercel Functions. The Vite build writes static assets to the root `public/` directory, which Vercel serves through its CDN. The `vercel.json` rewrite maps `/` to the generated `index.html`; API requests continue to the Express function. The `public/` directory is generated during the build and should not be committed.

1. Push the project to a Git provider and import it in Vercel, using the repository root as the project root.
2. Select the **Express** framework preset. Use `pnpm build` as the build command; leave the output directory unset so Vercel can deploy the Express function and the generated `public/` assets together.
3. Add `NEON_DATABASE_URL`, `IET_ADMIN_USERNAME`, `IET_ADMIN_PASSWORD` and `IET_SESSION_SECRET` under **Project Settings → Environment Variables**. Use the pooled Neon URL for application requests and a unique session secret of at least 32 characters. Keep these values server-side.
4. Deploy, then verify the app and `https://<deployment-domain>/api/health`.

Vercel's Express runtime serves files from `public/` as static assets; the Express `serveStatic` middleware is retained for running the production build outside Vercel.

## Budget rules

SIG allocations cannot sum above the IET-wide total or be reduced below actual spending. Each event's expense-item budgets must add up exactly to its planned event budget. Planned event budgets may exceed remaining SIG allocation, but actual spending across the SIG's events cannot exceed its allocation. Actual spend is tracked separately for each item and may differ from its planned budget. The dashboard's remaining balance is based on actual spend, not planned event budgets. Signed-in users can export the event ledger to CSV.

## Source areas

- `client/src/pages/Home.tsx`: single sign-in screen, dashboards, event creation/editing and funding pipeline.
- `client/src/index.css`: responsive workspace theme and credential/access styling.
- `server/_core/iet.ts`: credential auth, Neon/PostgreSQL bootstrap and protected budget API.
- `server/_core/index.ts`: Express runtime and IET API mounting.
- `client/public/manus-routes.json`: website route manifest.
