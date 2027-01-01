/**
 * Persistencia de la demo en Vercel Blob.
 * SQLite vive en /tmp durante la petición y el archivo se guarda fuera del filesystem efímero.
 */
import { get, head, put, BlobError, BlobNotFoundError, BlobPreconditionFailedError } from "@vercel/blob";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { closeDb, openDb } from "./db.js";
import { checkpointRedis, readFromRedis, redisPersistEnabled, writeThroughRedis } from "./redis-persist.js";

const DB_BLOB = "chispa/demo.sqlite";
const LOCK_BLOB = "chispa/demo.lock";
const LOCAL_DB = "/tmp/chispazo-demo.sqlite";
const LOCK_MS = 90_000;
const LOCK_WAIT_MS = 70_000;
const LOCK_RENEW_MS = 10_000;

type LockBody = { holder: string; expires: number };

export function blobPersistEnabled(): boolean {
  return Boolean(process.env.VERCEL || process.env.BLOB_READ_WRITE_TOKEN?.trim());
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function classifyBlobGet(
  result: { statusCode: number; stream: unknown } | null,
): "missing" | "ready" | "failed" {
  if (!result) return "missing";
  if (result.statusCode === 200 && result.stream) return "ready";
  return "failed";
}

async function blobExists(pathname: string): Promise<boolean> {
  try {
    await head(pathname);
    return true;
  } catch (err) {
    if (err instanceof BlobNotFoundError) return false;
    throw err;
  }
}

async function readBlob(pathname: string): Promise<{ bytes: Buffer; etag: string } | null> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const result = await get(pathname, { access: "private", useCache: false });
    const kind = classifyBlobGet(result);
    if (kind === "ready" && result?.statusCode === 200 && result.stream) {
      const bytes = Buffer.from(await new Response(result.stream).arrayBuffer());
      return { bytes, etag: result.blob.etag };
    }
    if (kind === "missing") {
      if (await blobExists(pathname)) {
        await sleep(40 + attempt * 40);
        continue;
      }
      return null;
    }
    await sleep(40 + attempt * 40);
  }
  throw new Error("blob_read_failed");
}

async function writeBlob(
  pathname: string,
  body: Buffer | string,
  options?: { etag?: string; createOnly?: boolean },
) {
  const createOnly = Boolean(options?.createOnly);
  await put(pathname, body, {
    access: "private",
    allowOverwrite: !createOnly,
    addRandomSuffix: false,
    contentType: pathname.endsWith(".sqlite") ? "application/vnd.sqlite3" : "application/json",
    ...(!createOnly && options?.etag ? { ifMatch: options.etag } : {}),
  });
}

function isLockWriteConflict(err: unknown): boolean {
  if (err instanceof BlobPreconditionFailedError) return true;
  if (!(err instanceof BlobError)) return false;
  return /exist/i.test(err.message);
}

function fileDigest(path: string): string {
  if (!existsSync(path)) return "";
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

async function acquireLock(holder: string): Promise<{ etag: string }> {
  const deadline = Date.now() + LOCK_WAIT_MS;
  let i = 0;
  while (Date.now() < deadline) {
    const current = await readBlob(LOCK_BLOB);
    const now = Date.now();
    if (current) {
      try {
        const parsed = JSON.parse(current.bytes.toString("utf8")) as LockBody;
        if (parsed.expires > now && parsed.holder !== holder) {
          await sleep(80 + Math.min(i, 20) * 20);
          i += 1;
          continue;
        }
      } catch {
        /* un lock ilegible se reemplaza */
      }
    }
    const body = JSON.stringify({ holder, expires: now + LOCK_MS } satisfies LockBody);
    try {
      if (current) await writeBlob(LOCK_BLOB, body, { etag: current.etag });
      else await writeBlob(LOCK_BLOB, body, { createOnly: true });
      const written = await readBlob(LOCK_BLOB);
      if (!written) throw new Error("blob_lock_missing");
      const parsed = JSON.parse(written.bytes.toString("utf8")) as LockBody;
      if (parsed.holder === holder) return { etag: written.etag };
    } catch (err) {
      if (!isLockWriteConflict(err)) {
        const raced = current ? null : await readBlob(LOCK_BLOB);
        if (!raced && Date.now() + 1_000 >= deadline) throw err;
      }
    }
    await sleep(80 + Math.min(i, 20) * 20);
    i += 1;
  }
  throw new Error("blob_lock_timeout");
}

async function renewLock(holder: string): Promise<void> {
  const current = await readBlob(LOCK_BLOB);
  if (!current) throw new Error("blob_lock_lost");
  const parsed = JSON.parse(current.bytes.toString("utf8")) as LockBody;
  if (parsed.holder !== holder) throw new Error("blob_lock_lost");
  const body = JSON.stringify({ holder, expires: Date.now() + LOCK_MS } satisfies LockBody);
  await writeBlob(LOCK_BLOB, body, { etag: current.etag });
  const written = await readBlob(LOCK_BLOB);
  if (!written) throw new Error("blob_lock_lost");
  const next = JSON.parse(written.bytes.toString("utf8")) as LockBody;
  if (next.holder !== holder) throw new Error("blob_lock_lost");
}

async function releaseLock(holder: string) {
  try {
    const current = await readBlob(LOCK_BLOB);
    if (!current) return;
    const parsed = JSON.parse(current.bytes.toString("utf8")) as LockBody;
    if (parsed.holder !== holder) return;
    await writeBlob(LOCK_BLOB, JSON.stringify({ holder: "", expires: 0 }), { etag: current.etag });
  } catch {
    /* el vencimiento del lock libera la siguiente petición */
  }
}

async function pullDb(): Promise<{ digest: string; etag?: string }> {
  process.env.CHISPAZO_DB_PATH = LOCAL_DB;
  closeDb();
  for (const extra of [`${LOCAL_DB}-wal`, `${LOCAL_DB}-shm`, `${LOCAL_DB}-journal`]) {
    if (existsSync(extra)) unlinkSync(extra);
  }
  const current = await readBlob(DB_BLOB);
  if (current) writeFileSync(LOCAL_DB, current.bytes);
  else if (existsSync(LOCAL_DB)) unlinkSync(LOCAL_DB);
  openDb(LOCAL_DB);
  return { digest: fileDigest(LOCAL_DB), etag: current?.etag };
}

async function pushDb(before: string, etag?: string): Promise<{ digest: string; etag?: string }> {
  closeDb();
  const after = fileDigest(LOCAL_DB);
  if (!after || after === before) {
    openDb(LOCAL_DB);
    return { digest: before, etag };
  }
  const bytes = readFileSync(LOCAL_DB);
  if (etag) await writeBlob(DB_BLOB, bytes, { etag });
  else await writeBlob(DB_BLOB, bytes, { createOnly: true });
  const written = await readBlob(DB_BLOB);
  openDb(LOCAL_DB);
  return { digest: after, etag: written?.etag };
}

let blobWrite: { holder: string; digest: string; etag?: string } | null = null;

/** Guarda SQLite en Blob o Redis sin soltar el lock de escritura. */
export async function checkpointPersistedDb(): Promise<void> {
  if (redisPersistEnabled()) {
    await checkpointRedis();
    return;
  }
  if (!blobWrite) return;
  await renewLock(blobWrite.holder);
  const saved = await pushDb(blobWrite.digest, blobWrite.etag);
  blobWrite.digest = saved.digest;
  blobWrite.etag = saved.etag;
}

let chain: Promise<unknown> = Promise.resolve();

function enqueue<T>(run: () => Promise<T>): Promise<T> {
  const next = chain.then(run, run);
  chain = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

function blobReady(): boolean {
  if (!blobPersistEnabled()) return false;
  if (!process.env.BLOB_READ_WRITE_TOKEN?.trim() && !process.env.BLOB_STORE_ID?.trim()) {
    throw new Error("blob_unconfigured");
  }
  return true;
}

/** Redis tiene prioridad. Blob queda como respaldo si no hay Redis configurado. */
export async function withPersistedDb<T>(work: () => Promise<T>): Promise<T> {
  if (redisPersistEnabled()) return enqueue(() => writeThroughRedis(work));
  if (!blobReady()) return work();
  return enqueue(() => runLocked(work));
}

/** Lecturas públicas. Redis no guarda SQLite: el tope por IP vive en Redis. Blob sí persiste el write. */
export async function withPersistedDbRead<T>(work: () => Promise<T>): Promise<T> {
  if (redisPersistEnabled()) return enqueue(() => readFromRedis(work));
  if (!blobReady()) return work();
  return enqueue(() => runLocked(work));
}

async function runLocked<T>(work: () => Promise<T>): Promise<T> {
  const holder = randomBytes(8).toString("hex");
  await acquireLock(holder);
  let lost = false;
  const renew = setInterval(() => {
    void renewLock(holder).catch(() => {
      lost = true;
    });
  }, LOCK_RENEW_MS);
  try {
    const pulled = await pullDb();
    blobWrite = { holder, digest: pulled.digest, etag: pulled.etag };
    const result = await work();
    if (lost) throw new Error("blob_lock_lost");
    await renewLock(holder);
    await pushDb(blobWrite.digest, blobWrite.etag);
    return result;
  } finally {
    blobWrite = null;
    clearInterval(renew);
    await releaseLock(holder);
  }
}
