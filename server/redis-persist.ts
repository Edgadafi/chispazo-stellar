/**
 * Persistencia de la demo en Upstash Redis (API REST, sin dependencias).
 * SQLite vive en /tmp durante la petición. Redis guarda el archivo, su versión y el lock.
 * La versión evita descargar la base cuando nada cambió.
 */
import { randomBytes } from "node:crypto";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { closeDb, openDb } from "./db.js";

const DB_KEY = "chispa:demo:db";
const VER_KEY = "chispa:demo:ver";
const LOCK_KEY = "chispa:demo:lock";
const LOCAL_DB = "/tmp/chispazo-demo.sqlite";
const LOCK_WAIT_MS = 40_000;

function lockMs(): number {
  const raw = Number(process.env.CHISPAZO_REDIS_LOCK_MS || "");
  if (Number.isInteger(raw) && raw >= 200) return raw;
  return 90_000;
}

function lockRenewMs(): number {
  return Math.max(50, Math.floor(lockMs() / 3));
}

/** Guarda base y versión solo si esta petición todavía tiene el lock. */
const SAVE = "if redis.call('get',KEYS[1])~=ARGV[1] then return 0 end redis.call('set',KEYS[2],ARGV[2]) redis.call('set',KEYS[3],ARGV[3]) return 1";
const RELEASE = "if redis.call('get',KEYS[1])==ARGV[1] then return redis.call('del',KEYS[1]) end return 0";
const RENEW = "if redis.call('get',KEYS[1])==ARGV[1] then return redis.call('pexpire',KEYS[1],ARGV[2]) end return 0";
/** Incrementa el tope compartido y pone vencimiento en el primer hit de la ventana. */
const TAKE = "local n=redis.call('INCR',KEYS[1]) if n==1 then redis.call('PEXPIRE',KEYS[1],ARGV[1]) end if n>tonumber(ARGV[2]) then return 0 end return 1";

function config() {
  const url = (process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || "").trim();
  const token = (process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || "").trim();
  return url && token ? { url: url.replace(/\/+$/, ""), token } : null;
}

export function redisPersistEnabled(): boolean {
  return config() !== null;
}

async function redis(...command: (string | number)[]): Promise<unknown> {
  const { url, token } = config()!;
  const res = await fetch(url, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify(command),
    signal: AbortSignal.timeout(8_000),
  });
  const data = (await res.json().catch(() => null)) as { result?: unknown; error?: string } | null;
  if (!res.ok || !data || data.error) throw new Error("redis_failed");
  return data.result ?? null;
}

let cached: { ver: string; bytes: Buffer } | null = null;

async function pullDb(): Promise<void> {
  process.env.CHISPAZO_DB_PATH = LOCAL_DB;
  closeDb();
  for (const path of [LOCAL_DB, `${LOCAL_DB}-wal`, `${LOCAL_DB}-shm`, `${LOCAL_DB}-journal`]) {
    if (existsSync(path)) unlinkSync(path);
  }
  const ver = (await redis("GET", VER_KEY)) as string | null;
  if (ver && cached?.ver !== ver) {
    const [data, current] = (await redis("MGET", DB_KEY, VER_KEY)) as [string | null, string | null];
    if (!data || !current) throw new Error("redis_db_missing");
    cached = { ver: current, bytes: Buffer.from(data, "base64") };
  }
  if (ver && cached) writeFileSync(LOCAL_DB, cached.bytes);
  openDb(LOCAL_DB);
}

function digest(): string {
  return existsSync(LOCAL_DB) ? createHash("sha256").update(readFileSync(LOCAL_DB)).digest("hex") : "";
}

export async function readFromRedis<T>(work: () => Promise<T>): Promise<T> {
  await pullDb();
  return work();
}

/** Tope por IP que sobrevive entre instancias. No depende de guardar SQLite. */
export async function takeRedisLimit(key: string, max: number, windowMs: number): Promise<boolean> {
  const allowed = await redis("EVAL", TAKE, 1, key, windowMs, max);
  return Number(allowed) === 1;
}

async function renewLock(holder: string): Promise<void> {
  const renewed = await redis("EVAL", RENEW, 1, LOCK_KEY, holder, lockMs());
  if (Number(renewed) !== 1) throw new Error("redis_lock_lost");
}

export async function writeThroughRedis<T>(work: () => Promise<T>): Promise<T> {
  const holder = randomBytes(8).toString("hex");
  const deadline = Date.now() + LOCK_WAIT_MS;
  while ((await redis("SET", LOCK_KEY, holder, "NX", "PX", lockMs())) !== "OK") {
    if (Date.now() > deadline) throw new Error("redis_lock_timeout");
    await new Promise((resolve) => setTimeout(resolve, 150 + Math.random() * 150));
  }
  let lost = false;
  const renew = setInterval(() => {
    void renewLock(holder).catch(() => {
      lost = true;
    });
  }, lockRenewMs());
  try {
    await pullDb();
    const before = digest();
    const result = await work();
    if (lost) throw new Error("redis_lock_lost");
    await renewLock(holder);
    closeDb();
    if (digest() !== before) {
      const bytes = readFileSync(LOCAL_DB);
      const ver = randomBytes(8).toString("hex");
      const saved = await redis("EVAL", SAVE, 3, LOCK_KEY, DB_KEY, VER_KEY, holder, bytes.toString("base64"), ver);
      if (Number(saved) !== 1) throw new Error("redis_lock_lost");
      cached = { ver, bytes };
    }
    openDb(LOCAL_DB);
    return result;
  } finally {
    clearInterval(renew);
    await redis("EVAL", RELEASE, 1, LOCK_KEY, holder).catch(() => undefined);
  }
}
