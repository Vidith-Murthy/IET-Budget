# IET NITK Budget Hub — implementation plan

## Product and access model

Build an IET NITK budget planning and tracking dashboard covering the annual total budget, SIG-level allocations for Cipher, Rovisp, Torsion and Venture, event budgets and category splits, and event funding statuses: approved, processing and received. Remove third-party/Google login; all application sign-ins use an institutional username and password with the custom secure, HTTP-only session cookie. One administrator is configured through server environment variables; this admin provisions named viewer accounts from the UI. Viewer usernames are `@nitk.edu.in` addresses and each viewer has an individual, salted scrypt password hash and read-only access. Mutations and budget APIs are authorized server-side.

Persist budget settings, SIG budgets, events, splits and viewer account hashes in the user's Neon PostgreSQL database using an SSL PostgreSQL pool, additive `CREATE TABLE IF NOT EXISTS` initialization, parameterized queries and repeat-safe seed inserts. Use `NEON_DATABASE_URL` on the server; never expose it to the frontend. Existing MySQL data is not copied automatically. Server-only admin credentials and session signing material remain environment variables; `.env.example` documents the blank required settings. If required authentication or Neon database settings are absent, the app fails closed and presents configuration guidance rather than granting a demo identity.

## Project structure

- `client/src/pages/Home.tsx`: signed-out flow and dashboard composition, navigation, data visualization, event creation/editing and status actions.
- `client/src/index.css`: responsive Ledger Noir visual system and component styling.
- `server/_core/iet.ts`: application-specific authentication, session, validation, role authorization, Neon PostgreSQL initialization and budget API endpoints.
- `server/_core/index.ts`: mounts the IET API with the existing Express/Vite server.
- `public/manus-routes.json`: the source-of-truth route manifest for the website.
- `.env.example`: blank Neon PostgreSQL connection URL, administrator username/password and session-secret settings.
- `plan.md` and `TODO.md`: approved design/implementation plan and outcome acceptance criteria.

## Design system — Ledger Noir

- **Design movement:** dark editorial finance workspace with restrained electric-blue accents.
- **Core principles:** precise numbers first; high contrast for scanability; calm, compact information density; controls that visibly respect viewer/admin permissions.
- **Color philosophy:** graphite and near-black layers feel focused and reduce glare; electric sky blue identifies active navigation and allocation; restrained green, amber and violet communicate received, processing and approved states.
- **Layout paradigm:** fixed desktop navigation rail with a wide, asymmetrical ledger workspace; compact KPI strip above a broad allocation chart and event ledger; responsive navigation and single-column cards on narrow screens.
- **Signature elements:** thin blue ledger-rule accents; tabular numerals with oversized budget totals; status pills paired with precise monochrome icons.
- **Interaction philosophy:** inline filtering, clear confirmation before saves, immediate visible feedback and read-only surfaces for viewers.
- **Animation:** restrained 160–220 ms opacity/position transitions, animated progress bars on first render only, no looping or distracting motion; respect reduced-motion settings.
- **Typography system:** Inter for the interface; tabular/monospaced numerals for money and percentages; compact uppercase labels for metadata.
- **Brand essence:** a precise allocation ledger for IET NITK student-interest-group operations; disciplined, transparent, dependable.
- **Brand voice:** concise and operational. Examples: “Every rupee has a line.” “Allocation updated.”
- **Wordmark and logo:** custom compact IET monogram built from aligned ledger bars, alongside the IET NITK name.
- **Signature brand color:** electric blue `#38BDF8` on deep graphite `#111827`.

## Serving and dependencies

Reuse the existing React/Express/tRPC server. The IET JSON API uses Express endpoints and a short-idle `pg` connection pool against Neon PostgreSQL. `NEON_DATABASE_URL` is a protected server secret in Webdev and a private local `.env` value for local development. The inherited generic platform template remains separate from the IET budget tables. Start the existing port-3000 managed development command through Webdev runtime configuration only after meaningful app content exists. Package the requested source as a ZIP excluding installed dependencies and build output; include `.env.example` and Neon setup instructions while excluding secrets.
