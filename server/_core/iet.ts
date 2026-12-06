import { randomBytes, randomUUID, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
import { parse as parseCookieHeader } from "cookie";
import type { Express, NextFunction, Request, Response } from "express";
import { Pool } from "pg";
import { SignJWT, jwtVerify } from "jose";

const COOKIE = "iet_budget_session";
const SIGS = ["Cipher", "Rovisp", "Torsion", "Venture"] as const;
const STATUSES = ["approved", "processing", "received"] as const;
const CATEGORIES = ["Venue", "Equipment", "Travel", "Marketing"];
const SESSION_SECONDS = 8 * 60 * 60;
type Sig = (typeof SIGS)[number];
type Status = (typeof STATUSES)[number];
type Role = "admin" | "viewer" | "sig";
type Session = { username: string; name: string; role: Role; sig?: Sig; sessionVersion: number };
type SplitInput = { category: string; amount: number; spent: number };
type EventInput = { id?: string; name: string; sig: Sig; date: string; venue: string; budget: number; splits: SplitInput[] };

const databaseUrl = process.env.NEON_DATABASE_URL;
const dbPool = databaseUrl ? new Pool({
  connectionString: databaseUrl,
  max: 8,
  idleTimeoutMillis: 240_000,
  allowExitOnIdle: true,
}) : null;
let dbInit: Promise<void> | null = null;
const adminAttempts = new Map<string, { count: number; firstAt: number }>();

function sessionKey() {
  const secret = process.env.IET_SESSION_SECRET;
  if (!secret || secret.length < 32) throw new Error("Set IET_SESSION_SECRET to a random value of at least 32 characters.");
  return new TextEncoder().encode(secret);
}
function appPool() {
  if (!dbPool) throw new Error("Neon PostgreSQL is not configured. Set NEON_DATABASE_URL.");
  return dbPool;
}
function postgresSql(sql: string) {
  let index = 0;
  return sql.replace(/\?/g, () => `$${++index}`);
}
async function execute(target: any, sql: string, values: unknown[] = []) {
  return target.query(postgresSql(sql), values);
}
async function query(sql: string, values: unknown[] = []) {
  const result = await execute(appPool(), sql, values);
  return result.rows as any[];
}

async function initDatabase() {
  if (dbInit) return dbInit;
  dbInit = (async () => {
    const pool = appPool();
    await pool.query(`CREATE TABLE IF NOT EXISTS iet_budget_settings (
      setting_key VARCHAR(64) PRIMARY KEY,
      amount NUMERIC(14,2) NOT NULL DEFAULT 0,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);
    await pool.query(`CREATE TABLE IF NOT EXISTS iet_accounts (
      username VARCHAR(120) PRIMARY KEY,
      password_hash CHAR(128) NOT NULL,
      password_salt CHAR(32) NOT NULL,
      role VARCHAR(16) NOT NULL CHECK (role IN ('admin', 'viewer', 'sig')),
      sig VARCHAR(32),
      session_version INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CHECK ((role = 'sig' AND sig IN ('Cipher', 'Rovisp', 'Torsion', 'Venture')) OR (role <> 'sig' AND sig IS NULL))
    )`);
    await pool.query("ALTER TABLE iet_accounts ADD COLUMN IF NOT EXISTS session_version INTEGER NOT NULL DEFAULT 0");
    await pool.query("CREATE UNIQUE INDEX IF NOT EXISTS iet_accounts_sig_unique_idx ON iet_accounts (sig) WHERE role = 'sig'");
    await pool.query(`CREATE TABLE IF NOT EXISTS iet_sig_budgets (
      sig VARCHAR(32) PRIMARY KEY,
      allocated NUMERIC(14,2) NOT NULL DEFAULT 0,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);
    await pool.query(`CREATE TABLE IF NOT EXISTS iet_budget_events (
      id VARCHAR(36) PRIMARY KEY,
      sig VARCHAR(32) NOT NULL,
      name VARCHAR(180) NOT NULL,
      event_date DATE NOT NULL,
      venue VARCHAR(180) NOT NULL DEFAULT '',
      budget NUMERIC(14,2) NOT NULL,
      status VARCHAR(24) NOT NULL DEFAULT 'processing',
      approval_status VARCHAR(16) NOT NULL DEFAULT 'approved',
      created_by VARCHAR(320) NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);
    await pool.query("ALTER TABLE iet_budget_events ADD COLUMN IF NOT EXISTS approval_status VARCHAR(16) NOT NULL DEFAULT 'approved'");
    await pool.query(`CREATE INDEX IF NOT EXISTS iet_events_sig_idx ON iet_budget_events (sig)`);
    await pool.query(`CREATE INDEX IF NOT EXISTS iet_events_date_idx ON iet_budget_events (event_date)`);
    await pool.query(`CREATE INDEX IF NOT EXISTS iet_events_status_idx ON iet_budget_events (status)`);
    await pool.query(`CREATE TABLE IF NOT EXISTS iet_event_splits (
      id BIGSERIAL PRIMARY KEY,
      event_id VARCHAR(36) NOT NULL REFERENCES iet_budget_events(id) ON DELETE CASCADE,
      category VARCHAR(80) NOT NULL,
      amount NUMERIC(14,2) NOT NULL DEFAULT 0,
      spent NUMERIC(14,2) NOT NULL DEFAULT 0
    )`);
    await pool.query("ALTER TABLE iet_event_splits ADD COLUMN IF NOT EXISTS spent NUMERIC(14,2) NOT NULL DEFAULT 0");
    await pool.query(`CREATE INDEX IF NOT EXISTS iet_splits_event_idx ON iet_event_splits (event_id)`);

    await execute(pool, "INSERT INTO iet_budget_settings (setting_key, amount) VALUES ('total_budget', ?) ON CONFLICT (setting_key) DO NOTHING", [1_200_000]);
    await pool.query("INSERT INTO iet_budget_settings (setting_key, amount) VALUES ('sample_data', 1) ON CONFLICT (setting_key) DO NOTHING");
    const sigAmounts: Record<Sig, number> = { Cipher: 300_000, Rovisp: 275_000, Torsion: 250_000, Venture: 375_000 };
    for (const sig of SIGS) await execute(pool, "INSERT INTO iet_sig_budgets (sig, allocated) VALUES (?, ?) ON CONFLICT (sig) DO NOTHING", [sig, sigAmounts[sig]]);
    const existing = await query("SELECT id FROM iet_budget_events LIMIT 1");
    if (existing.length === 0) {
      const examples = [
        { id: "seed-ciphercon-27", sig: "Cipher", name: "CipherCon ’27", date: "2027-01-16", venue: "NITK Main Auditorium", budget: 112000, status: "approved", splits: [40000, 30000, 18000, 24000] },
        { id: "seed-roborumble-27", sig: "Rovisp", name: "RoboRumble ’27", date: "2027-01-28", venue: "Innovation Centre", budget: 145000, status: "received", splits: [35000, 68000, 22000, 20000] },
        { id: "seed-designverse-27", sig: "Torsion", name: "DesignVerse", date: "2027-02-11", venue: "Silver Jubilee Hall", budget: 85000, status: "processing", splits: [28000, 12000, 10000, 35000] },
        { id: "seed-ignite-27", sig: "Venture", name: "Ignite Startup Summit", date: "2027-02-20", venue: "NITK Seminar Hall", budget: 175000, status: "approved", splits: [52000, 28000, 35000, 60000] },
        { id: "seed-ctf-27", sig: "Cipher", name: "Capture the Flag", date: "2027-03-06", venue: "Computer Centre", budget: 70000, status: "received", splits: [10000, 26000, 12000, 22000] },
        { id: "seed-botbuild-27", sig: "Rovisp", name: "Bot.Build Lab", date: "2027-03-14", venue: "Robotics Lab", budget: 52000, status: "processing", splits: [12000, 20000, 8000, 12000] },
      ];
      for (const event of examples) {
        await execute(pool, "INSERT INTO iet_budget_events (id, sig, name, event_date, venue, budget, status, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING", [event.id, event.sig, event.name, event.date, event.venue, event.budget, event.status, "Budget Hub seed"]);
        for (let i = 0; i < CATEGORIES.length; i++) {
          await execute(pool, "INSERT INTO iet_event_splits (event_id, category, amount) VALUES (?, ?, ?)", [event.id, CATEGORIES[i], event.splits[i]]);
        }
      }
    }
  })().catch(error => {
    dbInit = null;
    throw error;
  });
  return dbInit;
}

function secureRequest(req: Request) {
  const forwarded = req.get("x-forwarded-proto")?.split(",")[0]?.trim();
  if (forwarded) return forwarded === "https";
  return req.secure || process.env.NODE_ENV === "production";
}
function setSessionCookie(req: Request, res: Response, token: string) {
  const secure = secureRequest(req);
  res.cookie(COOKIE, token, {
    httpOnly: true,
    secure,
    sameSite: secure ? "none" : "lax",
    path: "/",
    maxAge: SESSION_SECONDS * 1000,
  });
}
function clearSessionCookie(req: Request, res: Response) {
  const secure = secureRequest(req);
  res.clearCookie(COOKIE, { httpOnly: true, secure, sameSite: secure ? "none" : "lax", path: "/" });
}
async function issueSession(req: Request, res: Response, user: Session) {
  const token = await new SignJWT({ username: user.username, name: user.name, role: user.role, sessionVersion: user.sessionVersion, ...(user.sig ? { sig: user.sig } : {}) })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuer("iet-nitk-budget")
    .setAudience("iet-nitk-budget-app")
    .setSubject(user.username)
    .setIssuedAt()
    .setExpirationTime(`${SESSION_SECONDS}s`)
    .sign(sessionKey());
  setSessionCookie(req, res, token);
}
async function readSession(req: Request): Promise<Session | null> {
  const token = parseCookieHeader(req.headers.cookie ?? "")[COOKIE];
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, sessionKey(), { algorithms: ["HS256"], issuer: "iet-nitk-budget", audience: "iet-nitk-budget-app" });
    const username = typeof payload.username === "string" ? payload.username : typeof payload.email === "string" ? payload.email : null;
    const sessionVersion = payload.sessionVersion === undefined ? 0 : payload.sessionVersion;
    if (!username || typeof payload.name !== "string" || !Number.isSafeInteger(sessionVersion) || (payload.role !== "admin" && payload.role !== "viewer" && payload.role !== "sig")) return null;
    if (payload.role === "sig") {
      if (typeof payload.sig !== "string" || !SIGS.includes(payload.sig as Sig)) return null;
      return { username, name: payload.name, role: "sig", sig: payload.sig as Sig, sessionVersion: sessionVersion as number };
    }
    return { username, name: payload.name, role: payload.role, sessionVersion: sessionVersion as number };
  } catch {
    return null;
  }
}
async function activeSession(req: Request): Promise<Session | null> {
  const user = await readSession(req);
  if (!user) return null;
  await initDatabase();
  const [account] = await query("SELECT role, sig, session_version AS \"sessionVersion\" FROM iet_accounts WHERE username = ? LIMIT 1", [user.username]);
  if (!account || account.role !== user.role || Number(account.sessionVersion) !== user.sessionVersion || (user.role === "sig" && account.sig !== user.sig)) return null;
  return user;
}
function sessionIdentity(user: Session) {
  return { username: user.username, name: user.name, role: user.role, ...(user.sig ? { sig: user.sig } : {}) };
}
function sendError(res: Response, status: number, error: string) {
  res.status(status).json({ error });
}
function derivePassword(password: string, salt: Buffer) {
  return new Promise<Buffer>((resolve, reject) => {
    scryptCallback(password, salt, 64, (error, derived) => error ? reject(error) : resolve(derived as Buffer));
  });
}
async function passwordHash(password: string, salt: Buffer = randomBytes(16)) {
  return { salt: salt.toString("hex"), hash: (await derivePassword(password, salt)).toString("hex") };
}
async function passwordMatches(password: string, saltHex: string, hashHex: string) {
  const actual = await derivePassword(password, Buffer.from(saltHex, "hex"));
  const expected = Buffer.from(hashHex, "hex");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
function accountUsername(value: unknown) {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}
function asAmount(value: unknown) {
  const n = Number(value);
  return Number.isSafeInteger(n) && n >= 0 ? n : NaN;
}
function verifyOrigin(req: Request, res: Response, next: NextFunction) {
  const origin = req.get("origin");
  if (!origin) return sendError(res, 403, "Request origin could not be verified.");
  const host = req.get("x-forwarded-host")?.split(",")[0]?.trim() || req.get("host");
  try {
    if (new URL(origin).host !== host) return sendError(res, 403, "Cross-origin request blocked.");
  } catch {
    return sendError(res, 403, "Invalid request origin.");
  }
  next();
}
function requireUser(req: Request, res: Response, next: NextFunction) {
  void activeSession(req).then(user => {
    if (!user) return sendError(res, 401, "Sign in to continue.");
    (req as Request & { ietUser?: Session }).ietUser = user;
    next();
  }).catch(() => sendError(res, 401, "Your session could not be verified. Please sign in again."));
}
function requireAdmin(req: Request, res: Response, next: NextFunction) {
  const user = (req as Request & { ietUser?: Session }).ietUser;
  if (user?.role !== "admin") return sendError(res, 403, "Administrator access is required for this action.");
  next();
}
function safeMessage(error: unknown) {
  console.error("[IET budget API]", error instanceof Error ? error.message : "Unknown error");
  return "The request could not be completed. Check that the database and sign-in settings are configured.";
}

async function getOverview() {
  await initDatabase();
  const [settings, sigRows, eventRows, splitRows] = await Promise.all([
    query(`SELECT amount, (SELECT amount FROM iet_budget_settings WHERE setting_key = 'sample_data') AS "sampleData" FROM iet_budget_settings WHERE setting_key = 'total_budget' LIMIT 1`),
    query("SELECT sig, allocated FROM iet_sig_budgets"),
    query(`SELECT id, sig, name, TO_CHAR(event_date, 'YYYY-MM-DD') AS date, venue, budget, status, approval_status AS "approvalStatus", created_by AS "createdBy" FROM iet_budget_events ORDER BY event_date ASC, created_at DESC`),
    query(`SELECT event_id AS "eventId", category, amount, spent FROM iet_event_splits ORDER BY id ASC`),
  ]);
  const splitsByEvent = new Map<string, SplitInput[]>();
  for (const split of splitRows) {
    const items = splitsByEvent.get(split.eventId) ?? [];
    items.push({ category: split.category, amount: Number(split.amount), spent: Number(split.spent) });
    splitsByEvent.set(split.eventId, items);
  }
  const events = eventRows.map(row => {
    const splits = splitsByEvent.get(row.id) ?? [];
    return { ...row, budget: Number(row.budget), spent: splits.reduce((sum, split) => sum + split.spent, 0), status: STATUSES.includes(row.status as Status) ? row.status as Status : "processing", approvalStatus: row.approvalStatus === "approved" ? "approved" : "pending", splits };
  });
  const sigs = SIGS.map(name => {
    const row = sigRows.find(item => item.sig === name);
    const sigEvents = events.filter(event => event.sig === name);
    return {
      name,
      allocated: Number(row?.allocated ?? 0),
      plannedBudget: sigEvents.reduce((sum, event) => sum + event.budget, 0),
      spent: sigEvents.reduce((sum, event) => sum + event.spent, 0),
      received: sigEvents.filter(event => event.approvalStatus === "approved" && event.status === "received").reduce((sum, event) => sum + event.budget, 0),
      events: sigEvents.length,
    };
  });
  return {
    totalBudget: Number(settings[0]?.amount ?? 0),
    sampleData: Number(settings[0]?.sampleData ?? 0) > 0,
    sigs,
    events,
    categories: CATEGORIES,
    refreshedAt: new Date().toISOString(),
  };
}

function validateEvent(body: any): { value?: EventInput; error?: string } {
  if (!body || typeof body !== "object") return { error: "Provide event details." };
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const venue = typeof body.venue === "string" ? body.venue.trim() : "";
  const sig = body.sig;
  const date = typeof body.date === "string" ? body.date : "";
  const budget = asAmount(body.budget);
  if (name.length < 2 || name.length > 180) return { error: "Event name must be between 2 and 180 characters." };
  if (!SIGS.includes(sig)) return { error: "Select one of the four IET NITK SIGs." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`))) return { error: "Enter a valid event date." };
  if (venue.length > 180) return { error: "Venue must be 180 characters or fewer." };
  if (!Number.isSafeInteger(budget) || budget <= 0) return { error: "Event budget must be a positive whole number of rupees." };
  if (!Array.isArray(body.splits) || body.splits.length < 1 || body.splits.length > 12) return { error: "Add between 1 and 12 budget split categories." };
  const seen = new Set<string>();
  const splits: SplitInput[] = [];
  for (const item of body.splits) {
    const category = typeof item?.category === "string" ? item.category.trim() : "";
    const amount = asAmount(item?.amount);
    const spent = asAmount(item?.spent ?? 0);
    if (!category || category.length > 80 || seen.has(category.toLowerCase())) return { error: "Each budget split needs a unique category name." };
    if (!Number.isSafeInteger(amount)) return { error: "Budget split amounts must be non-negative whole numbers." };
    if (!Number.isSafeInteger(spent)) return { error: "Actual spend must be a non-negative whole number of rupees." };
    seen.add(category.toLowerCase());
    splits.push({ category, amount, spent });
  }
  if (splits.reduce((sum, item) => sum + item.amount, 0) !== budget) return { error: "Budget split amounts must add up exactly to the event budget." };
  const id = typeof body.id === "string" && /^[\w-]{1,36}$/.test(body.id) ? body.id : undefined;
  return { value: { id, name, sig, date, venue, budget, splits } };
}

export function registerIetRoutes(app: Express) {
  app.get("/api/iet/config", async (_req, res) => {
    try {
      await initDatabase();
      const [result] = await query("SELECT COUNT(*) AS count FROM iet_accounts");
      res.set("Cache-Control", "no-store").json({ loginEnabled: Number(result?.count ?? 0) > 0 });
    } catch (error) {
      sendError(res, 503, safeMessage(error));
    }
  });

  app.post("/api/iet/auth/login", verifyOrigin, async (req, res) => {
    const username = accountUsername(req.body?.username);
    const password = typeof req.body?.password === "string" ? req.body.password : "";
    if (!username || username.length > 120 || /\s/.test(username) || password.length > 256) return sendError(res, 401, "Username or password is incorrect.");
    const attemptKey = `${req.ip}:${username}`;
    const now = Date.now();
    const previous = adminAttempts.get(attemptKey);
    if (previous && now - previous.firstAt < 15 * 60_000 && previous.count >= 5) return sendError(res, 429, "Too many sign-in attempts. Wait 15 minutes and try again.");
    if (!previous || now - previous.firstAt >= 15 * 60_000) adminAttempts.set(attemptKey, { count: 1, firstAt: now });
    else previous.count += 1;
    try {
      await initDatabase();
      const [account] = await query("SELECT username, password_hash AS hash, password_salt AS salt, role, sig, session_version AS \"sessionVersion\" FROM iet_accounts WHERE username = ? LIMIT 1", [username]);
      if (!account || !await passwordMatches(password, account.salt.trim(), account.hash.trim())) return sendError(res, 401, "Username or password is incorrect.");
      const role = account.role as Role;
      const sig = role === "sig" ? account.sig as Sig : undefined;
      if (!["admin", "viewer", "sig"].includes(role) || (role === "sig" && !SIGS.includes(sig!))) return sendError(res, 401, "Username or password is incorrect.");
      const name = role === "admin" ? "Budget administrator" : role === "viewer" ? "Budget viewer" : `${sig} team`;
      const user: Session = { username: account.username, name, role, sessionVersion: Number(account.sessionVersion), ...(sig ? { sig } : {}) };
      await issueSession(req, res, user);
      adminAttempts.delete(attemptKey);
      res.json({ user: sessionIdentity(user) });
    } catch (error) { sendError(res, 503, safeMessage(error)); }
  });

  app.get("/api/iet/auth/me", async (req, res) => {
    const user = await activeSession(req);
    if (!user) return sendError(res, 401, "Sign in to view the IET NITK budget workspace.");
    res.set("Cache-Control", "no-store").json({ user: sessionIdentity(user) });
  });
  app.post("/api/iet/auth/logout", verifyOrigin, (req, res) => {
    clearSessionCookie(req, res);
    res.json({ success: true });
  });

  app.get("/api/iet/accounts", requireUser, requireAdmin, async (_req, res) => {
    try {
      await initDatabase();
      const accounts = await query(`SELECT username, role, sig, created_at AS "createdAt"
        FROM iet_accounts
        ORDER BY CASE role WHEN 'admin' THEN 0 WHEN 'viewer' THEN 1 ELSE 2 END, sig ASC NULLS FIRST, username ASC`);
      res.set("Cache-Control", "no-store").json({ accounts });
    } catch (error) { sendError(res, 503, safeMessage(error)); }
  });

  app.patch("/api/iet/accounts/:username/password", requireUser, requireAdmin, verifyOrigin, async (req, res) => {
    const username = accountUsername(req.params.username);
    const password = req.body?.password;
    if (!username || username.length > 120 || /\s/.test(username)) return sendError(res, 400, "Provide a valid account username.");
    if (typeof password !== "string" || password.length < 12 || password.length > 256) {
      return sendError(res, 400, "New passwords must be 12–256 characters.");
    }
    try {
      await initDatabase();
      const [account] = await query("SELECT username FROM iet_accounts WHERE username = ? LIMIT 1", [username]);
      if (!account) return sendError(res, 404, "Account not found.");
      const { salt, hash } = await passwordHash(password);
      await execute(appPool(), "UPDATE iet_accounts SET password_hash = ?, password_salt = ?, session_version = session_version + 1 WHERE username = ?", [hash, salt, username]);
      const user = (req as Request & { ietUser?: Session }).ietUser!;
      const requiresLogin = username === user.username;
      if (requiresLogin) clearSessionCookie(req, res);
      res.json({ username, requiresLogin });
    } catch (error) { sendError(res, 503, safeMessage(error)); }
  });

  app.get("/api/iet/overview", requireUser, async (_req, res) => {
    try {
      await initDatabase();
      res.set("Cache-Control", "no-store").json(await getOverview());
    } catch (error) { sendError(res, 503, safeMessage(error)); }
  });

  app.put("/api/iet/budgets", requireUser, requireAdmin, verifyOrigin, async (req, res) => {
    const total = asAmount(req.body?.totalBudget);
    const input = req.body?.sigs;
    if (!Number.isSafeInteger(total) || total <= 0) return sendError(res, 400, "Overall budget must be a positive whole number of rupees.");
    if (!Array.isArray(input) || input.length !== SIGS.length) return sendError(res, 400, "Provide allocations for all four SIGs.");
    const amounts = new Map<string, number>();
    for (const item of input) {
      if (!SIGS.includes(item?.name) || amounts.has(item.name)) return sendError(res, 400, "SIG allocation must include Cipher, Rovisp, Torsion and Venture exactly once.");
      const amount = asAmount(item.allocated);
      if (!Number.isSafeInteger(amount)) return sendError(res, 400, "SIG budgets must be non-negative whole numbers of rupees.");
      amounts.set(item.name, amount);
    }
    if (Array.from(amounts.values()).reduce((sum, n) => sum + n, 0) > total) return sendError(res, 400, "SIG allocations cannot exceed the IET NITK total budget.");
    try {
      await initDatabase();
      const connection = await appPool().connect();
      try {
        await connection.query("BEGIN");
        await connection.query("SELECT sig FROM iet_sig_budgets FOR UPDATE");
        const eventRows = (await execute(connection, `SELECT e.sig, COALESCE(SUM(s.spent), 0) AS spent
          FROM iet_budget_events e
          LEFT JOIN iet_event_splits s ON s.event_id = e.id
          GROUP BY e.sig`)).rows;
        for (const row of eventRows as any[]) {
          if ((amounts.get(row.sig) ?? 0) < Number(row.spent)) {
            await connection.query("ROLLBACK");
            return sendError(res, 400, `${row.sig} allocation cannot be lower than its actual spending.`);
          }
        }
        await execute(connection, "UPDATE iet_budget_settings SET amount = ? WHERE setting_key = 'total_budget'", [total]);
        await execute(connection, "UPDATE iet_budget_settings SET amount = 0 WHERE setting_key = 'sample_data'");
        for (const name of SIGS) await execute(connection, "UPDATE iet_sig_budgets SET allocated = ? WHERE sig = ?", [amounts.get(name)!, name]);
        await connection.query("COMMIT");
      } catch (error) { await connection.query("ROLLBACK"); throw error; }
      finally { connection.release(); }
      res.json(await getOverview());
    } catch (error) { sendError(res, 503, safeMessage(error)); }
  });

  app.post("/api/iet/events", requireUser, verifyOrigin, async (req, res) => {
    const validation = validateEvent(req.body);
    if (!validation.value) return sendError(res, 400, validation.error || "Invalid event details.");
    const event = validation.value;
    const user = (req as Request & { ietUser?: Session }).ietUser!;
    if (user.role === "viewer") return sendError(res, 403, "View-only accounts cannot create or edit events.");
    if (user.role === "sig" && event.sig !== user.sig) return sendError(res, 403, "SIG accounts can only submit events for their own SIG.");
    if (user.role === "sig" && event.splits.some(split => split.spent !== 0)) return sendError(res, 400, "Actual spending can only be recorded by an administrator after approval.");
    try {
      await initDatabase();
      const id = event.id || randomUUID();
      const connection = await appPool().connect();
      try {
        await connection.query("BEGIN");
        let existing: any[] = [];
        if (event.id) {
          existing = (await execute(connection, "SELECT id, sig, created_by AS \"createdBy\", approval_status AS \"approvalStatus\" FROM iet_budget_events WHERE id = ? LIMIT 1 FOR UPDATE", [id])).rows as any[];
          if (!existing.length) {
            await connection.query("ROLLBACK");
            return sendError(res, 404, "That event could not be found.");
          }
          if (user.role === "sig" && (existing[0].createdBy !== user.username || existing[0].approvalStatus !== "pending" || existing[0].sig !== user.sig)) {
            await connection.query("ROLLBACK");
            return sendError(res, 403, "SIG accounts can only edit their own events while awaiting admin approval.");
          }
        }
        const budgets = (await execute(connection, "SELECT allocated FROM iet_sig_budgets WHERE sig = ? LIMIT 1 FOR UPDATE", [event.sig])).rows;
        const current = (await execute(connection, `SELECT COALESCE(SUM(s.spent), 0) AS spent
          FROM iet_budget_events e
          LEFT JOIN iet_event_splits s ON s.event_id = e.id
          WHERE e.sig = ? AND e.id <> ?`, [event.sig, event.id || ""])).rows;
        const proposedSpend = event.splits.reduce((sum, split) => sum + split.spent, 0);
        const availableForSpend = Number((budgets as any[])[0]?.allocated ?? 0) - Number((current as any[])[0]?.spent ?? 0);
        if (!(budgets as any[]).length || proposedSpend > availableForSpend) {
          await connection.query("ROLLBACK");
          return sendError(res, 400, `${event.sig} has only ${Math.max(0, availableForSpend)} available for actual spending.`);
        }
        if (event.id) {
          await execute(connection, "UPDATE iet_budget_events SET sig = ?, name = ?, event_date = ?, venue = ?, budget = ? WHERE id = ?", [event.sig, event.name, event.date, event.venue, event.budget, id]);
          await execute(connection, "DELETE FROM iet_event_splits WHERE event_id = ?", [id]);
        } else {
          const approvalStatus = user.role === "admin" ? "approved" : "pending";
          await execute(connection, "INSERT INTO iet_budget_events (id, sig, name, event_date, venue, budget, status, approval_status, created_by) VALUES (?, ?, ?, ?, ?, ?, 'processing', ?, ?)", [id, event.sig, event.name, event.date, event.venue, event.budget, approvalStatus, user.username]);
        }
        for (const split of event.splits) await execute(connection, "INSERT INTO iet_event_splits (event_id, category, amount, spent) VALUES (?, ?, ?, ?)", [id, split.category, split.amount, split.spent]);
        await execute(connection, "UPDATE iet_budget_settings SET amount = 0 WHERE setting_key = 'sample_data'");
        await connection.query("COMMIT");
      } catch (error) { await connection.query("ROLLBACK"); throw error; }
      finally { connection.release(); }
      res.status(event.id ? 200 : 201).json(await getOverview());
    } catch (error) { sendError(res, 503, safeMessage(error)); }
  });

  app.patch("/api/iet/events/:id/status", requireUser, requireAdmin, verifyOrigin, async (req, res) => {
    const status = req.body?.status;
    if (!STATUSES.includes(status)) return sendError(res, 400, "Choose Event Approved, Bills submitted or Reimbursed.");
    try {
      await initDatabase();
      const found = await query("SELECT id, approval_status AS \"approvalStatus\" FROM iet_budget_events WHERE id = ? LIMIT 1", [req.params.id]);
      if (!found.length) return sendError(res, 404, "Event not found.");
      if (found[0].approvalStatus !== "approved") return sendError(res, 409, "Approve the SIG submission before updating its funding status.");
      await execute(appPool(), "UPDATE iet_budget_events SET status = ? WHERE id = ?", [status, req.params.id]);
      await execute(appPool(), "UPDATE iet_budget_settings SET amount = 0 WHERE setting_key = 'sample_data'");
      res.json(await getOverview());
    } catch (error) { sendError(res, 503, safeMessage(error)); }
  });

  app.patch("/api/iet/events/:id/approval", requireUser, requireAdmin, verifyOrigin, async (req, res) => {
    const approvalStatus = req.body?.approvalStatus;
    if (approvalStatus !== "approved") return sendError(res, 400, "Approval status must be approved.");
    try {
      await initDatabase();
      const result = await execute(appPool(), "UPDATE iet_budget_events SET approval_status = ?, status = CASE WHEN approval_status = 'pending' THEN 'approved' ELSE status END WHERE id = ?", [approvalStatus, req.params.id]);
      if (!result.rowCount) return sendError(res, 404, "Event not found.");
      res.json(await getOverview());
    } catch (error) { sendError(res, 503, safeMessage(error)); }
  });

  app.delete("/api/iet/events/:id", requireUser, verifyOrigin, async (req, res) => {
    try {
      await initDatabase();
      const user = (req as Request & { ietUser?: Session }).ietUser!;
      if (user.role === "viewer") return sendError(res, 403, "View-only accounts cannot delete events.");
      const result = user.role === "admin"
        ? await execute(appPool(), "DELETE FROM iet_budget_events WHERE id = ?", [req.params.id])
        : await execute(appPool(), "DELETE FROM iet_budget_events WHERE id = ? AND sig = ? AND created_by = ? AND approval_status = 'pending'", [req.params.id, user.sig, user.username]);
      if (!result.rowCount) return sendError(res, user.role === "admin" ? 404 : 403, user.role === "admin" ? "Event not found." : "SIG accounts can only delete their own events while awaiting admin approval.");
      await execute(appPool(), "UPDATE iet_budget_settings SET amount = 0 WHERE setting_key = 'sample_data'");
      res.json(await getOverview());
    } catch (error) { sendError(res, 503, safeMessage(error)); }
  });
}
