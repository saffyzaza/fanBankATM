import { randomBytes, createHash, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { Pool, type PoolClient } from "pg";
import type { Member, WalletData } from "../wallet";

const scrypt = promisify(scryptCallback);
const DATA_DIR = path.join(process.cwd(), "data");
const DATA_FILE = path.join(DATA_DIR, "couple-wallet.json");
const SESSION_COOKIE = "cw_session";
const SESSION_AGE_SECONDS = 60 * 60 * 24 * 30;

export type MemberRecord = { name: string; salt: string; hash: string; failedAttempts: number; lockedUntil: number };
export type CoupleRecord = {
  id: string;
  code: string;
  inviteCode: string;
  members: { me: MemberRecord; partner?: MemberRecord };
  data: WalletData;
  sessions: Record<string, { member: Member; expiresAt: number }>;
};
export type Store = { version: 1; couples: CoupleRecord[] };
export type Session = { couple: CoupleRecord; member: Member; tokenHash: string };

let writeQueue: Promise<void> = Promise.resolve();
let postgresPool: Pool | undefined;
let tableReady: Promise<void> | undefined;

function emptyStore(): Store { return { version: 1, couples: [] }; }

function parseStore(value: unknown): Store {
  const parsed: unknown = typeof value === "string" ? JSON.parse(value) : value;
  if (parsed && typeof parsed === "object" && (parsed as Store).version === 1 && Array.isArray((parsed as Store).couples)) return parsed as Store;
  throw new Error("รูปแบบข้อมูลบนเซิร์ฟเวอร์ไม่ถูกต้อง");
}

function getPostgresPool(): Pool | null {
  const connectionString = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (!connectionString) {
    if (process.env.VERCEL) throw new Error("ต้องเชื่อมฐานข้อมูล Postgres และตั้งค่า DATABASE_URL บน Vercel");
    return null;
  }
  postgresPool ??= new Pool({ connectionString, max: 3 });
  return postgresPool;
}

async function ensureTable(pool: Pool) {
  tableReady ??= pool.query("CREATE TABLE IF NOT EXISTS couple_wallet_store (id integer PRIMARY KEY CHECK (id = 1), data jsonb NOT NULL)")
    .then(() => undefined)
    .catch((error: unknown) => { tableReady = undefined; throw error; });
  await tableReady;
}

async function updatePostgres<T>(pool: Pool, mutate: (store: Store) => Promise<T> | T): Promise<T> {
  await ensureTable(pool);
  const client: PoolClient = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("INSERT INTO couple_wallet_store (id, data) VALUES (1, $1::jsonb) ON CONFLICT (id) DO NOTHING", [JSON.stringify(emptyStore())]);
    const result = await client.query<{ data: Store }>("SELECT data FROM couple_wallet_store WHERE id = 1 FOR UPDATE");
    const store = parseStore(result.rows[0].data);
    const output = await mutate(store);
    await client.query("UPDATE couple_wallet_store SET data = $1::jsonb WHERE id = 1", [JSON.stringify(store)]);
    await client.query("COMMIT");
    return output;
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch { /* Preserve the original error. */ }
    throw error;
  } finally {
    client.release();
  }
}

export async function readStore(): Promise<Store> {
  const pool = getPostgresPool();
  if (pool) {
    await ensureTable(pool);
    const result = await pool.query<{ data: Store }>("SELECT data FROM couple_wallet_store WHERE id = 1");
    return result.rows.length ? parseStore(result.rows[0].data) : emptyStore();
  }
  try {
    const raw = await readFile(DATA_FILE, "utf8");
    return parseStore(raw);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return emptyStore();
    throw error;
  }
}

async function saveStore(store: Store) {
  await mkdir(DATA_DIR, { recursive: true, mode: 0o700 });
  const temporary = path.join(DATA_DIR, `couple-wallet.${randomBytes(8).toString("hex")}.tmp`);
  await writeFile(temporary, JSON.stringify(store), { encoding: "utf8", mode: 0o600 });
  await rename(temporary, DATA_FILE);
}

export async function updateStore<T>(mutate: (store: Store) => Promise<T> | T): Promise<T> {
  const pool = getPostgresPool();
  if (pool) return updatePostgres(pool, mutate);
  const previous = writeQueue;
  let release!: () => void;
  writeQueue = new Promise<void>((resolve) => { release = resolve; });
  await previous;
  try {
    const store = await readStore();
    const result = await mutate(store);
    await saveStore(store);
    return result;
  } finally {
    release();
  }
}

export function randomCode(bytes: number) { return randomBytes(bytes).toString("hex").toUpperCase(); }
export function tokenHash(token: string) { return createHash("sha256").update(token).digest("hex"); }
export function newSessionToken() { return randomBytes(32).toString("base64url"); }

export async function hashPin(pin: string, salt = randomBytes(16).toString("hex")) {
  const hash = (await scrypt(pin, salt, 64)) as Buffer;
  return { salt, hash: hash.toString("hex") };
}

export async function verifyPin(pin: string, member: MemberRecord) {
  const candidate = (await scrypt(pin, member.salt, 64)) as Buffer;
  const expected = Buffer.from(member.hash, "hex");
  return candidate.length === expected.length && timingSafeEqual(candidate, expected);
}

function getCookie(request: Request, name: string) {
  const cookie = request.headers.get("cookie") ?? "";
  const match = cookie.split(";").map((part) => part.trim()).find((part) => part.startsWith(`${name}=`));
  return match ? match.slice(name.length + 1) : "";
}

export function sessionToken(request: Request) { return getCookie(request, SESSION_COOKIE); }

export async function getSession(request: Request): Promise<Session | null> {
  const token = sessionToken(request);
  if (!token) return null;
  const hash = tokenHash(token);
  const store = await readStore();
  for (const couple of store.couples) {
    const session = couple.sessions[hash];
    if (session && session.expiresAt > Date.now() && couple.members[session.member]) return { couple, member: session.member, tokenHash: hash };
  }
  return null;
}

export function attachSessionCookie(response: Response, token: string, request: Request) {
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  response.headers.set("Set-Cookie", `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${SESSION_AGE_SECONDS}${secure}`);
  return response;
}

export function clearSessionCookie(response: Response) {
  response.headers.set("Set-Cookie", `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0`);
  return response;
}

export function addSession(couple: CoupleRecord, member: Member) {
  const token = newSessionToken();
  couple.sessions[tokenHash(token)] = { member, expiresAt: Date.now() + SESSION_AGE_SECONDS * 1000 };
  return token;
}

export function safeContext(couple: CoupleRecord, member: Member) {
  return {
    member,
    name: couple.members[member]?.name ?? "",
    coupleCode: couple.code,
    inviteCode: member === "me" && !couple.members.partner ? couple.inviteCode : "",
    partnerName: couple.members.partner?.name ?? "",
    ownerName: couple.members.me.name,
  };
}

export function sameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  return !origin || origin === new URL(request.url).origin;
}
