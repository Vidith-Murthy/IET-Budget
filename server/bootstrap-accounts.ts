import "dotenv/config";
import { randomBytes, scrypt as scryptCallback } from "node:crypto";
import { promisify } from "node:util";
import { Pool } from "pg";

const scrypt = promisify(scryptCallback) as (password: string, salt: Buffer, keyLength: number) => Promise<Buffer>;
const sigs = ["Cipher", "Rovisp", "Torsion", "Venture"] as const;
type Sig = (typeof sigs)[number];
type Account = { username: string; password: string; role: "admin" | "viewer" | "sig"; sig: Sig | null; generated: boolean };

function normalizedUsername(value: string) {
  const username = value.trim().toLowerCase();
  if (!username || username.length > 120 || /\s/.test(username)) throw new Error("Account usernames must be 1–120 characters with no whitespace.");
  return username;
}

async function passwordHash(password: string) {
  if (password.length < 12 || password.length > 256) throw new Error("Account passwords must be 12–256 characters.");
  const salt = randomBytes(16);
  const hash = await scrypt(password, salt, 64);
  return { salt: salt.toString("hex"), hash: hash.toString("hex") };
}

async function bootstrap() {
  const connectionString = process.env.NEON_DATABASE_URL;
  if (!connectionString) throw new Error("Set NEON_DATABASE_URL in your local environment before bootstrapping accounts.");

  const adminUsername = process.env.IET_ADMIN_USERNAME;
  const adminPassword = process.env.IET_ADMIN_PASSWORD;
  if (!adminUsername || !adminPassword) throw new Error("Set IET_ADMIN_USERNAME and IET_ADMIN_PASSWORD for the initial administrator.");

  const viewerUsername = process.env.IET_VIEWER_USERNAME;
  const viewerPassword = process.env.IET_VIEWER_PASSWORD;
  if (Boolean(viewerUsername) !== Boolean(viewerPassword)) throw new Error("Set both IET_VIEWER_USERNAME and IET_VIEWER_PASSWORD, or neither.");

  const accounts: Account[] = [{
    username: normalizedUsername(adminUsername),
    password: adminPassword,
    role: "admin",
    sig: null,
    generated: false,
  }];
  if (viewerUsername && viewerPassword) {
    accounts.push({ username: normalizedUsername(viewerUsername), password: viewerPassword, role: "viewer", sig: null, generated: false });
  }
  for (const sig of sigs) {
    const key = sig.toUpperCase();
    const configuredPassword = process.env[`IET_${key}_PASSWORD`];
    accounts.push({
      username: normalizedUsername(process.env[`IET_${key}_USERNAME`] || sig.toLowerCase()),
      password: configuredPassword || randomBytes(24).toString("base64url"),
      role: "sig",
      sig,
      generated: !configuredPassword,
    });
  }
  if (new Set(accounts.map(account => account.username)).size !== accounts.length) throw new Error("Every configured account must have a distinct username.");

  const pool = new Pool({ connectionString, max: 1 });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(`CREATE TABLE IF NOT EXISTS iet_accounts (
      username VARCHAR(120) PRIMARY KEY,
      password_hash CHAR(128) NOT NULL,
      password_salt CHAR(32) NOT NULL,
      role VARCHAR(16) NOT NULL CHECK (role IN ('admin', 'viewer', 'sig')),
      sig VARCHAR(32),
      session_version INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CHECK ((role = 'sig' AND sig IN ('Cipher', 'Rovisp', 'Torsion', 'Venture')) OR (role <> 'sig' AND sig IS NULL))
    )`);
    await client.query("CREATE UNIQUE INDEX IF NOT EXISTS iet_accounts_sig_unique_idx ON iet_accounts (sig) WHERE role = 'sig'");
    const existing = await client.query("SELECT COUNT(*) AS count FROM iet_accounts");
    if (Number(existing.rows[0]?.count ?? 0) > 0) throw new Error("Accounts already exist. Bootstrap only runs on an empty account table.");

    for (const account of accounts) {
      const { salt, hash } = await passwordHash(account.password);
      await client.query(
        "INSERT INTO iet_accounts (username, password_hash, password_salt, role, sig) VALUES ($1, $2, $3, $4, $5)",
        [account.username, hash, salt, account.role, account.sig],
      );
    }
    await client.query("COMMIT");

    const generatedAccounts = accounts.filter(account => account.generated);
    console.log(`Bootstrapped ${accounts.length} accounts into Neon using salted scrypt password hashes.`);
    if (generatedAccounts.length) {
      console.log("Save and securely share these one-time generated SIG credentials now:");
      for (const account of generatedAccounts) {
        console.log(`${account.sig}: username=${account.username} password=${account.password}`);
      }
    }
    console.log("Remove the credential variables from .env and hosting settings after importing. Keep NEON_DATABASE_URL and IET_SESSION_SECRET configured.");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

bootstrap().catch(error => {
  console.error("Account bootstrap failed:", error instanceof Error ? error.message : "Unknown error");
  process.exitCode = 1;
});
