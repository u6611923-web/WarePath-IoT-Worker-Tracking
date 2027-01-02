import "../config";
import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { promisify } from "node:util";
import type { Point } from "../types";

export type Account = { id: number; name: string; email: string; role: "admin" | "worker" };
type AccountRecord = Account & { password_hash: string; active: number };
export const SESSION_MS = 8 * 60 * 60 * 1000;

const databasePath = process.env.WAREPATH_ACCOUNTS_DB || resolve(__dirname, "../../.warepath/accounts.sqlite");
if (databasePath !== ":memory:") mkdirSync(dirname(databasePath), { recursive: true, mode: 0o700 });
const db = new DatabaseSync(databasePath);
db.exec(`
  PRAGMA foreign_keys = ON;
  PRAGMA busy_timeout = 3000;
  CREATE TABLE IF NOT EXISTS accounts (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE,
    role TEXT NOT NULL CHECK (role IN ('admin', 'worker')), password_hash TEXT NOT NULL,
    tracker_id TEXT UNIQUE
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY, account_id INTEGER NOT NULL REFERENCES accounts(id),
    expires_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS sessions_by_account ON sessions(account_id, expires_at);
  CREATE TABLE IF NOT EXISTS tracker_activity (
    id INTEGER PRIMARY KEY, account_id INTEGER REFERENCES accounts(id),
    tracker_id TEXT NOT NULL, x INTEGER NOT NULL, y INTEGER NOT NULL, reported_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS activity_by_tracker ON tracker_activity(tracker_id, id);
`);

if (!db.prepare("SELECT 1 FROM pragma_table_info('accounts') WHERE name='active'").get()) {
  db.exec("ALTER TABLE accounts ADD COLUMN active INTEGER NOT NULL DEFAULT 1");
}

if (!db.prepare("SELECT 1 FROM pragma_table_info('accounts') WHERE name='phone'").get()) {
  db.exec("ALTER TABLE accounts ADD COLUMN phone TEXT NOT NULL DEFAULT ''");
}

const deriveKey = promisify(scrypt) as (
  password: string, salt: Buffer, length: number, options: { N: number; r: number; p: number; maxmem: number },
) => Promise<Buffer>;

function hashPassword(password: string, salt: Buffer) {
  return deriveKey(password, salt, 64, { N: 131072, r: 8, p: 1, maxmem: 160 * 1024 * 1024 });
}

export function normalizedEmail(email: string) {
  return email.trim().toLowerCase();
}

function publicAccount({ id, name, email, role }: Account): Account {
  return { id, name, email, role };
}

export async function createAccount(name: string, email: string, password: string, role: Account["role"]) {
  name = name.trim();
  email = normalizedEmail(email);
  if (!name || name.length > 100 || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error("Enter a name and a valid email address.");
  }
  if (password.length < 12 || password.length > 128) throw new Error("Use a password of 12 to 128 characters.");
  if (db.prepare("SELECT id FROM accounts WHERE email=?").get(email)) throw new Error("That email already has an account.");
  const salt = randomBytes(16);
  const key = await hashPassword(password, salt);
  const result = db.prepare("INSERT INTO accounts(name,email,password_hash,role) VALUES (?,?,?,?) ON CONFLICT(email) DO NOTHING")
    .run(name, email, `${salt.toString("hex")}:${key.toString("hex")}`, role);
  if (!result.changes) throw new Error("That email already has an account.");
  return { id: Number(result.lastInsertRowid), name, email, role };
}

export async function authenticate(email: string, password: string): Promise<Account | null> {
  if (password.length < 12 || password.length > 128 || email.length > 254) return null;
  const account = db.prepare("SELECT * FROM accounts WHERE email=?").get(normalizedEmail(email)) as AccountRecord | undefined;
  const [saltHex, keyHex] = (account?.password_hash ?? `${"0".repeat(32)}:${"0".repeat(128)}`).split(":");
  const derived = await hashPassword(password, Buffer.from(saltHex, "hex"));
  const matches = timingSafeEqual(derived, Buffer.from(keyHex, "hex"));
  return account && account.active && matches ? publicAccount(account) : null;
}

const tokenHash = (token: string) => createHash("sha256").update(token).digest("hex");

export function createSession(account: Account) {
  const token = randomBytes(32).toString("hex");
  db.prepare("DELETE FROM sessions WHERE expires_at<=?").run(Date.now());
  db.prepare("INSERT INTO sessions VALUES (?,?,?)").run(tokenHash(token), account.id, Date.now() + SESSION_MS);
  return token;
}

export function sessionToken(cookie: string | undefined): string | undefined {
  return cookie?.match(/(?:^|;\s*)warepath_session=([a-f0-9]{64})(?:;|$)/)?.[1];
}

export function getSession(token: string | undefined): Account | null {
  if (!token) return null;
  const account = db.prepare(`
    SELECT a.id, a.name, a.email, a.role FROM sessions s JOIN accounts a ON a.id=s.account_id
    WHERE s.token_hash=? AND s.expires_at>? AND a.active=1
  `).get(tokenHash(token), Date.now()) as Account | undefined;
  return account ? publicAccount(account) : null;
}

export function revokeSession(token: string | undefined) {
  if (token) db.prepare("DELETE FROM sessions WHERE token_hash=?").run(tokenHash(token));
}

export function workersAndActivity() {
  const workers = db.prepare(`
    SELECT a.id, a.name, a.email, a.tracker_id AS trackerId, a.phone,
      EXISTS(SELECT 1 FROM sessions s WHERE s.account_id=a.id AND s.expires_at>?) AS signedIn,
      (SELECT MAX(t.reported_at) FROM tracker_activity t WHERE t.account_id=a.id) AS lastLocationAt
    FROM accounts a WHERE a.role='worker' AND a.active=1 ORDER BY signedIn DESC, a.name COLLATE NOCASE
  `).all(Date.now()).map((worker) => ({ ...worker, signedIn: Boolean(worker.signedIn) }));
  const activity = db.prepare(`
    SELECT t.id, a.name AS workerName, t.tracker_id AS trackerId, t.x, t.y, t.reported_at AS reportedAt
    FROM tracker_activity t LEFT JOIN accounts a ON a.id=t.account_id ORDER BY t.id DESC LIMIT 100
  `).all();
  return { workers, activity };
}

export function assignTracker(id: number, trackerId: string | null) {
  if (trackerId && db.prepare("SELECT 1 FROM accounts WHERE tracker_id=? AND id<>?").get(trackerId, id)) {
    return "That tracker is already assigned.";
  }
  const result = db.prepare("UPDATE accounts SET tracker_id=? WHERE id=? AND role='worker' AND active=1").run(trackerId, id);
  return result.changes === 0 ? "Worker account not found." : null;
}

export function recordTrackerLocation(trackerId: string, point: Point) {
  const account = db.prepare("SELECT id FROM accounts WHERE role='worker' AND tracker_id=?").get(trackerId);
  if (!account && trackerId !== "W001") return;
  const accountId = (account?.id as number | undefined) ?? null;
  const last = db.prepare("SELECT account_id, x, y FROM tracker_activity WHERE tracker_id=? ORDER BY id DESC LIMIT 1").get(trackerId);
  if (last && last.account_id === accountId && last.x === point.x && last.y === point.y) return;
  db.prepare("INSERT INTO tracker_activity(account_id,tracker_id,x,y,reported_at) VALUES(?,?,?,?,?)")
    .run(accountId, trackerId, point.x, point.y, new Date().toISOString());
}

export function updateWorker(id: number, name: string, email: string) {
  name = name.trim();
  email = normalizedEmail(email);
  if (!name || name.length > 100 || email.length > 254 || !email.includes("@")) return "Enter a name and a valid email address.";
  if (db.prepare("SELECT 1 FROM accounts WHERE email=? AND id<>?").get(email, id)) return "That email already has an account.";
  const result = db.prepare("UPDATE accounts SET name=?, email=? WHERE id=? AND role='worker' AND active=1").run(name, email, id);
  return result.changes ? null : "Worker account not found.";
}

export function removeWorker(id: number) {
  const result = db.prepare("UPDATE accounts SET active=0, tracker_id=NULL WHERE id=? AND role='worker' AND active=1").run(id);
  if (!result.changes) return "Worker account not found.";
  db.prepare("DELETE FROM sessions WHERE account_id=?").run(id);
  return null;
}

export function setPhone(id: number, phone: string) {
  db.prepare("UPDATE accounts SET phone=? WHERE id=? AND role='worker'").run(phone, id);
}

export function getProfile(id: number) {
  return db.prepare("SELECT id, name, email, role, phone FROM accounts WHERE id=?").get(id);
}

export function setMyPhone(id: number, phone: string) {
  db.prepare("UPDATE accounts SET phone=? WHERE id=?").run(phone, id);
}

export async function changePassword(id: number, email: string, current: string, next: string, token: string) {
  if (next.length < 12 || next.length > 128) return "Use a new password of 12 to 128 characters.";
  if (!(await authenticate(email, current))) return "Current password is incorrect.";
  const salt = randomBytes(16);
  const key = await hashPassword(next, salt);
  db.prepare("UPDATE accounts SET password_hash=? WHERE id=?").run(`${salt.toString("hex")}:${key.toString("hex")}`, id);
  db.prepare("DELETE FROM sessions WHERE account_id=? AND token_hash<>?").run(id, tokenHash(token));
  return null;
}
