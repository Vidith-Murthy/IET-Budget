import { afterEach, describe, expect, it, vi } from "vitest";
import { scryptSync } from "node:crypto";
import type { Server } from "node:http";
import express from "express";

const { accounts, events } = vi.hoisted(() => ({
  accounts: new Map<string, Record<string, string | null>>(),
  events: new Map<string, Record<string, string>>(),
}));

vi.mock("pg", () => {
  class Pool {
    async query(sql: string, values: unknown[] = []) {
      const statement = sql.replace(/\s+/g, " ").trim();
      if (statement.includes("SELECT COUNT(*) AS count FROM iet_accounts")) return { rows: [{ count: accounts.size }], rowCount: 1 };
      if (statement.includes("SELECT sig, created_by AS") && statement.includes("FROM iet_budget_events WHERE id")) {
        const event = events.get(String(values[0]));
        return { rows: event ? [{ sig: event.sig, createdBy: event.createdBy, approvalStatus: event.approvalStatus }] : [], rowCount: event ? 1 : 0 };
      }
      if (statement.includes("SELECT id, approval_status AS") && statement.includes("FROM iet_budget_events WHERE id")) {
        const event = events.get(String(values[0]));
        return { rows: event ? [{ id: values[0], approvalStatus: event.approvalStatus }] : [], rowCount: event ? 1 : 0 };
      }
      if (statement.includes("DELETE FROM iet_budget_events WHERE id = $1 AND sig = $2")) {
        const event = events.get(String(values[0]));
        if (event && event.sig === values[1] && event.createdBy === values[2] && event.approvalStatus === "pending") {
          events.delete(String(values[0]));
          return { rows: [], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      }
      if (statement.includes("FROM iet_accounts WHERE username")) {
        const account = accounts.get(String(values[0]));
        if (!account) return { rows: [], rowCount: 0 };
        if (statement.includes("password_hash AS")) return { rows: [{ ...account, hash: account.password_hash, salt: account.password_salt }], rowCount: 1 };
        return { rows: [{ role: account.role, sig: account.sig }], rowCount: 1 };
      }
      return { rows: [], rowCount: 1 };
    }

    async connect() {
      return { query: this.query.bind(this), release() {} };
    }

    async end() {}
  }
  return { Pool };
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
  accounts.clear();
  events.clear();
});

async function startTestServer() {
  vi.stubEnv("NEON_DATABASE_URL", "postgres://test:test@localhost/test");
  vi.stubEnv("IET_SESSION_SECRET", "test-session-secret-with-at-least-32-characters");
  const { registerIetRoutes } = await import("./_core/iet");
  const app = express();
  app.use(express.json());
  registerIetRoutes(app);
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>(resolve => server.once("listening", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Test server did not bind to a TCP port.");
  return { server, baseUrl: `http://127.0.0.1:${address.port}` };
}

function addAccount(username: string, password: string, role: string, sig: string | null = null) {
  const salt = "a".repeat(32);
  accounts.set(username, {
    username,
    password_hash: scryptSync(password, Buffer.from(salt, "hex"), 64).toString("hex"),
    password_salt: salt,
    role,
    sig,
  });
}

async function closeServer(server: Server) {
  await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
}

describe("IET workspace authentication", () => {
  it("authenticates the administrator from the account store", async () => {
    addAccount("budget-admin", "test-admin-password", "admin");
    const { server, baseUrl } = await startTestServer();
    try {
      const login = await fetch(`${baseUrl}/api/iet/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: baseUrl },
        body: JSON.stringify({ username: "budget-admin", password: "test-admin-password" }),
      });

      expect(login.status).toBe(200);
      expect((await login.json()).user).toMatchObject({ username: "budget-admin", role: "admin" });
    } finally {
      await closeServer(server);
    }
  });

  it("authenticates a viewer and rejects budget writes", async () => {
    addAccount("budget-viewer", "test-viewer-password", "viewer");
    const { server, baseUrl } = await startTestServer();
    try {
      const login = await fetch(`${baseUrl}/api/iet/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: baseUrl },
        body: JSON.stringify({ username: "budget-viewer", password: "test-viewer-password" }),
      });
      const cookie = login.headers.get("set-cookie")?.split(";")[0];

      expect(login.status).toBe(200);
      expect((await login.json()).user).toMatchObject({ username: "budget-viewer", role: "viewer" });
      expect(cookie).toBeTruthy();

      const writeAttempt = await fetch(`${baseUrl}/api/iet/budgets`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Origin: baseUrl, Cookie: cookie! },
        body: JSON.stringify({}),
      });
      expect(writeAttempt.status).toBe(403);
    } finally {
      await closeServer(server);
    }
  });

  it("issues a SIG-scoped session identity", async () => {
    addAccount("cipher-team", "test-cipher-password", "sig", "Cipher");
    const { server, baseUrl } = await startTestServer();
    try {
      const login = await fetch(`${baseUrl}/api/iet/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: baseUrl },
        body: JSON.stringify({ username: "cipher-team", password: "test-cipher-password" }),
      });

      expect(login.status).toBe(200);
      expect((await login.json()).user).toMatchObject({ username: "cipher-team", role: "sig", sig: "Cipher" });
    } finally {
      await closeServer(server);
    }
  });

  it("prevents a SIG account from submitting an event for another SIG", async () => {
    addAccount("cipher-team", "test-cipher-password", "sig", "Cipher");
    const { server, baseUrl } = await startTestServer();
    try {
      const login = await fetch(`${baseUrl}/api/iet/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: baseUrl },
        body: JSON.stringify({ username: "cipher-team", password: "test-cipher-password" }),
      });
      const cookie = login.headers.get("set-cookie")?.split(";")[0];
      const submit = await fetch(`${baseUrl}/api/iet/events`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: baseUrl, Cookie: cookie! },
        body: JSON.stringify({
          name: "Rovisp event",
          sig: "Rovisp",
          date: "2027-06-01",
          venue: "NITK",
          budget: 100,
          splits: [{ category: "Venue", amount: 100, spent: 0 }],
        }),
      });

      expect(submit.status).toBe(403);
    } finally {
      await closeServer(server);
    }
  });

  it("prevents a SIG account from deleting admin-created or approved events", async () => {
    addAccount("cipher-team", "test-cipher-password", "sig", "Cipher");
    events.set("admin-event", { sig: "Cipher", createdBy: "budget-admin", approvalStatus: "pending" });
    events.set("approved-event", { sig: "Cipher", createdBy: "cipher-team", approvalStatus: "approved" });
    const { server, baseUrl } = await startTestServer();
    try {
      const login = await fetch(`${baseUrl}/api/iet/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: baseUrl },
        body: JSON.stringify({ username: "cipher-team", password: "test-cipher-password" }),
      });
      const cookie = login.headers.get("set-cookie")?.split(";")[0];

      for (const id of ["admin-event", "approved-event"]) {
        const deletion = await fetch(`${baseUrl}/api/iet/events/${id}`, {
          method: "DELETE",
          headers: { Origin: baseUrl, Cookie: cookie! },
        });
        expect(deletion.status).toBe(403);
      }
    } finally {
      await closeServer(server);
    }
  });

  it("requires admin approval before changing a SIG event's funding status", async () => {
    addAccount("budget-admin", "test-admin-password", "admin");
    events.set("pending-event", { sig: "Cipher", createdBy: "cipher-team", approvalStatus: "pending" });
    const { server, baseUrl } = await startTestServer();
    try {
      const login = await fetch(`${baseUrl}/api/iet/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: baseUrl },
        body: JSON.stringify({ username: "budget-admin", password: "test-admin-password" }),
      });
      const cookie = login.headers.get("set-cookie")?.split(";")[0];
      const status = await fetch(`${baseUrl}/api/iet/events/pending-event/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Origin: baseUrl, Cookie: cookie! },
        body: JSON.stringify({ status: "received" }),
      });

      expect(status.status).toBe(409);
    } finally {
      await closeServer(server);
    }
  });
});
