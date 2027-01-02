import { getProfile, setMyPhone, changePassword } from "../services/accounts";
import { Router, type Request, type Response } from "express";
import {
  assignTracker, authenticate, createAccount, createSession, getSession,
  revokeSession, SESSION_MS, sessionToken, workersAndActivity, updateWorker, removeWorker, setPhone,
} from "../services/accounts";

export const accountFor = (request: Request) => getSession(sessionToken(request.headers.cookie));
export const adminOnly = (request: Request, response: Response, next: () => void) => {
  if (accountFor(request)?.role === "admin") next();
  else response.status(403).json({ error: "Administrator access required." });
};

export function accountRoutes(frontendOrigin: string, onRevoked: (token: string) => void) {
  const router = Router();
  const attempts = new Map<string, number[]>();
  let hashing = 0;
  const cookieOptions = { httpOnly: true, sameSite: "strict" as const, secure: frontendOrigin.startsWith("https:"), path: "/" };
  const endSession = (request: Request) => {
    const token = sessionToken(request.headers.cookie);
    revokeSession(token);
    if (token) onRevoked(token);
  };

  router.use((request, response, next) => {
    response.set("Cache-Control", "no-store");
    if (request.method !== "GET" && request.get("origin") !== frontendOrigin) {
      response.status(403).json({ error: "Use the WarePath website to change accounts." });
      return;
    }
    next();
  });

  router.get("/me", (request, response) => response.json({ account: accountFor(request) }));
  router.post(["/register", "/login"], async (request, response) => {
    const now = Date.now();
    for (const [address, times] of attempts) {
      if (times.at(-1)! <= now - 60_000) attempts.delete(address);
    }
    const address = request.ip ?? "local";
    const recent = (attempts.get(address) ?? []).filter((time) => time > now - 60_000);
    if (recent.length >= 10 || hashing >= 2) {
      response.status(429).json({ error: "Too many attempts. Try again shortly." });
      return;
    }
    attempts.set(address, [...recent, now]);
    const { email, password, name } = request.body ?? {};
    if (typeof email !== "string" || typeof password !== "string") {
      response.status(400).json({ error: "Enter your email and password." });
      return;
    }
    const register = request.path === "/register";
    if (register && typeof name !== "string") {
      response.status(400).json({ error: "Enter your name." });
      return;
    }
    hashing++;
    try {
      const account = register ? await createAccount(name, email, password, "worker") : await authenticate(email, password);
      if (!account) {
        response.status(401).json({ error: "Email or password is incorrect." });
        return;
      }
      endSession(request);
      response.cookie("warepath_session", createSession(account), { ...cookieOptions, maxAge: SESSION_MS });
      response.status(register ? 201 : 200).json({ account });
    } catch (error) {
      if (!register) throw error;
      response.status(400).json({ error: error instanceof Error ? error.message : "Could not register." });
    } finally {
      hashing--;
    }
  });
  router.post("/logout", (request, response) => {
    endSession(request);
    response.clearCookie("warepath_session", cookieOptions).json({ account: null });
  });
  router.get("/admin", adminOnly, (_request, response) => response.json(workersAndActivity()));
  router.put("/admin/workers/:id/tracker", adminOnly, (request, response) => {
    const id = Number(request.params.id);
    const trackerId = request.body?.trackerId;
    if (!Number.isSafeInteger(id) || id < 1 || (trackerId !== null && (typeof trackerId !== "string" || !/^W\d{3}$/.test(trackerId)))) {
      response.status(400).json({ error: "Use a tracker ID such as W001, or clear the assignment." });
      return;
    }
    const error = assignTracker(id, trackerId);
    if (error) response.status(409).json({ error });
    else response.json(workersAndActivity());
  });
  router.post("/admin/workers", adminOnly, async (request, response) => {
    const { name, email, password } = request.body ?? {};
    if (typeof name !== "string" || typeof email !== "string" || typeof password !== "string") {
      response.status(400).json({ error: "Enter a name, email and password." });
      return;
    }
    const phone = String(request.body?.phone ?? "").trim();
    if (!/^[0-9+() -]{0,20}$/.test(phone)) {
      response.status(400).json({ error: "Enter a valid phone number." });
      return;
    }
    try {
      const account = await createAccount(name, email, password, "worker");
      setPhone(account.id, phone);
      response.status(201).json(workersAndActivity());
    } catch (error) {
      response.status(400).json({ error: error instanceof Error ? error.message : "Could not add the worker." });
    }
  });
  router.put("/admin/workers/:id", adminOnly, (request, response) => {
    const { name, email } = request.body ?? {};
    if (typeof name !== "string" || typeof email !== "string") {
      response.status(400).json({ error: "Enter a name and email." });
      return;
    }
    const phone = String(request.body?.phone ?? "").trim();
    if (!/^[0-9+() -]{0,20}$/.test(phone)) {
      response.status(400).json({ error: "Enter a valid phone number." });
      return;
    }
    const id = Number(request.params.id);
    const error = updateWorker(id, name, email);
    if (error) {
      response.status(400).json({ error });
      return;
    }
    setPhone(id, phone);
    response.json(workersAndActivity());
  });
  router.post("/admin/workers/:id/remove", adminOnly, (request, response) => {
    const error = removeWorker(Number(request.params.id));
    if (error) response.status(404).json({ error });
    else response.json(workersAndActivity());
  });
  router.get("/profile", (request, response) => {
    const account = accountFor(request);
    if (!account) response.status(401).json({ error: "Please sign in." });
    else response.json(getProfile(account.id));
  });
  router.put("/profile", (request, response) => {
    const account = accountFor(request);
    const phone = String(request.body?.phone ?? "").trim();
    if (!account) response.status(401).json({ error: "Please sign in." });
    else if (!/^[0-9+() -]{0,20}$/.test(phone)) response.status(400).json({ error: "Enter a valid phone number." });
    else {
      setMyPhone(account.id, phone);
      response.json(getProfile(account.id));
    }
  });
  router.put("/password", async (request, response) => {
    const account = accountFor(request);
    if (!account) {
      response.status(401).json({ error: "Please sign in." });
      return;
    }
    const { current, next } = request.body ?? {};
    const error = await changePassword(account.id, account.email, String(current ?? ""), String(next ?? ""),
      sessionToken(request.headers.cookie)!);
    if (error) response.status(400).json({ error });
    else response.json({ ok: true });
  });
  return router;
}
