import { afterEach, describe, expect, it, vi } from "vitest";
import express from "express";
import { registerIetRoutes } from "./_core/iet";

afterEach(() => vi.unstubAllEnvs());

describe("IET workspace authentication", () => {
  it("allows a non-email admin username and exposes no viewer account route", async () => {
    vi.stubEnv("IET_ADMIN_USERNAME", "budget-admin");
    vi.stubEnv("IET_ADMIN_PASSWORD", "test-password");
    vi.stubEnv("IET_SESSION_SECRET", "test-session-secret-with-at-least-32-characters");

    const app = express();
    app.use(express.json());
    registerIetRoutes(app);
    const server = app.listen(0, "127.0.0.1");

    try {
      await new Promise<void>(resolve => server.once("listening", resolve));
      const address = server.address();
      if (!address || typeof address === "string") throw new Error("Test server did not bind to a TCP port.");
      const baseUrl = `http://127.0.0.1:${address.port}`;
      const login = await fetch(`${baseUrl}/api/iet/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: baseUrl },
        body: JSON.stringify({ username: "budget-admin", password: "test-password" }),
      });

      expect(login.status).toBe(200);
      expect((await login.json()).user).toMatchObject({ username: "budget-admin", role: "admin" });
      expect((await fetch(`${baseUrl}/api/iet/viewers`)).status).toBe(404);
    } finally {
      await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    }
  });
});
