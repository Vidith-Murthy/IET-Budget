# Delivery outcomes

The latest request replaces Google/OAuth sign-in with username-and-password-only access. Configuration intentionally fails closed until the operator sets the server-side administrator credentials and session key.

- [x] **Username/password roles:** “Remove oauth and let there be only username and password.” All product sign-in uses a single username/password form. One configured admin has write access; NITK email usernames have individual viewer passwords provisioned by that admin and only read access. Passwords are salted scrypt hashes; no public registration or Google sign-in is present.

- [x] **Overall budget and SIG allocations:** “there is a total budget for IET NITK and there are 4 sigs under it (Cipher, Rovisp, Torsion, Venture)”; “there should be total budget tracking sigwise budget allocation.” Admin can set the IET-wide budget and allocate it among exactly Cipher, Rovisp, Torsion and Venture; dashboard shows total, SIG allocations, event commitments and remaining/available amounts.

- [x] **SIG event creation and budget splits:** “the admin can put the event for any sig with the budget allocatted and also budget split for that event”; “sigwise budget tracking event creation with budget for any sig.” Admin can create events under any SIG, assign an event budget, split it across expense categories, and edit event details; SIG and event views show allocations and remaining values.

- [x] **Funding-status tracking and read-only views:** “also whether the money is approved/processing/received” and “other necessary functions.” Every event displays one of approved, processing or received; admins can update it, while viewers browse dashboard, SIG budgets, events, splits and statuses without changing data.

- [x] **Neon PostgreSQL persistence:** “make the database neon db.” Store budget settings, SIG allocations, events, expense splits and viewer accounts in the user's Neon PostgreSQL database through a private `NEON_DATABASE_URL`; create tables and first-run sample data idempotently; keep database credentials server-side. Existing MySQL data is not copied automatically. The Neon URL is stored as a server-side Webdev secret, and a PostgreSQL `SELECT` connection test succeeded.

- [x] **Requested updated ZIP:** “send zip and also make UI beautiful.” Create a source ZIP with the password-only UI, credential setup docs, viewer management and Neon PostgreSQL support, excluding dependency caches, build output, Git data and private credentials.
