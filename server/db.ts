/**
 * Estado local en SQLite. Sobrevive reinicios y no guarda secretos de Stellar.
 */
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { randomBytes } from "node:crypto";

export type ChainOp = {
  kind: string;
  tx_hash: string;
  stellar_expert_url: string;
  status: string;
};

export type StoredReceivable = {
  id: string;
  merchant_ref: string;
  merchant_hash: string;
  amount_cents: number;
  status: "issued" | "settled" | "allocated";
  payment_ref: string | null;
  payment_hash: string | null;
  treasury_cents: number;
  tax_cents: number;
  tax_is_estimate: number;
  quote_json: string;
  etherfuse_mode: string | null;
  etherfuse_note: string | null;
  issued_at: string;
  settled_at: string | null;
  receipt_hash: string | null;
  audit_hash: string;
  chain_status: "local_only" | "pending" | "submitted";
  chain_note: string;
};

let db: DatabaseSync | null = null;
let dbPath = "";

function pathFromEnv(): string {
  return process.env.CHISPAZO_DB_PATH?.trim() || "data/chispazo.sqlite";
}

export function openDb(path = pathFromEnv()): DatabaseSync {
  if (db && dbPath === path) return db;
  if (db) {
    db.close();
    db = null;
  }
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  db = new DatabaseSync(path);
  dbPath = path;
  db.exec(`
    CREATE TABLE IF NOT EXISTS meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS receivables (
      id TEXT PRIMARY KEY,
      merchant_ref TEXT NOT NULL,
      merchant_hash TEXT NOT NULL,
      amount_cents INTEGER NOT NULL,
      status TEXT NOT NULL,
      payment_ref TEXT,
      payment_hash TEXT,
      treasury_cents INTEGER NOT NULL,
      tax_cents INTEGER NOT NULL,
      tax_is_estimate INTEGER NOT NULL,
      quote_json TEXT NOT NULL,
      etherfuse_mode TEXT,
      etherfuse_note TEXT,
      issued_at TEXT NOT NULL,
      settled_at TEXT,
      receipt_hash TEXT,
      audit_hash TEXT NOT NULL,
      chain_status TEXT NOT NULL,
      chain_note TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS payments (
      payment_ref TEXT PRIMARY KEY,
      receivable_id TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS operations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      receivable_id TEXT,
      kind TEXT NOT NULL,
      tx_hash TEXT NOT NULL,
      stellar_expert_url TEXT NOT NULL,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS agent_spends (
      spend_hash TEXT PRIMARY KEY,
      payee_hash TEXT NOT NULL,
      amount_cents INTEGER NOT NULL,
      recorded_at TEXT NOT NULL,
      tx_hash TEXT,
      stellar_expert_url TEXT
    );
  `);
  return db;
}

export function closeDb() {
  if (db) {
    db.close();
    db = null;
    dbPath = "";
  }
}

export function getMeta(key: string): string | null {
  const row = openDb().prepare("SELECT value FROM meta WHERE key = ?").get(key) as
    | { value: string }
    | undefined;
  return row?.value ?? null;
}

export function setMeta(key: string, value: string) {
  openDb()
    .prepare(
      `INSERT INTO meta (key, value) VALUES (?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    )
    .run(key, value);
}

export function deleteMeta(key: string) {
  openDb().prepare("DELETE FROM meta WHERE key = ?").run(key);
}

export function hashSalt(): Buffer {
  const conn = openDb();
  const row = conn.prepare("SELECT value FROM meta WHERE key = ?").get("hash_salt") as
    | { value: string }
    | undefined;
  if (row?.value) return Buffer.from(row.value, "hex");
  const salt = randomBytes(32);
  conn.prepare("INSERT INTO meta (key, value) VALUES (?, ?)").run("hash_salt", salt.toString("hex"));
  return salt;
}

export function getReceivableRow(id: string): StoredReceivable | null {
  const row = openDb().prepare("SELECT * FROM receivables WHERE id = ?").get(id) as
    | StoredReceivable
    | undefined;
  return row ?? null;
}

export function insertReceivable(row: StoredReceivable) {
  openDb()
    .prepare(
      `INSERT INTO receivables (
        id, merchant_ref, merchant_hash, amount_cents, status, payment_ref, payment_hash,
        treasury_cents, tax_cents, tax_is_estimate, quote_json, etherfuse_mode, etherfuse_note,
        issued_at, settled_at, receipt_hash, audit_hash, chain_status, chain_note
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      row.id,
      row.merchant_ref,
      row.merchant_hash,
      row.amount_cents,
      row.status,
      row.payment_ref,
      row.payment_hash,
      row.treasury_cents,
      row.tax_cents,
      row.tax_is_estimate,
      row.quote_json,
      row.etherfuse_mode,
      row.etherfuse_note,
      row.issued_at,
      row.settled_at,
      row.receipt_hash,
      row.audit_hash,
      row.chain_status,
      row.chain_note,
    );
}

export function updateReceivable(row: StoredReceivable) {
  openDb()
    .prepare(
      `UPDATE receivables SET
        status = ?, payment_ref = ?, payment_hash = ?, treasury_cents = ?, tax_cents = ?,
        tax_is_estimate = ?, etherfuse_mode = ?, etherfuse_note = ?, settled_at = ?,
        receipt_hash = ?, audit_hash = ?, chain_status = ?, chain_note = ?
      WHERE id = ?`,
    )
    .run(
      row.status,
      row.payment_ref,
      row.payment_hash,
      row.treasury_cents,
      row.tax_cents,
      row.tax_is_estimate,
      row.etherfuse_mode,
      row.etherfuse_note,
      row.settled_at,
      row.receipt_hash,
      row.audit_hash,
      row.chain_status,
      row.chain_note,
      row.id,
    );
}

export function paymentOwner(paymentRef: string): string | null {
  const row = openDb().prepare("SELECT receivable_id FROM payments WHERE payment_ref = ?").get(paymentRef) as
    | { receivable_id: string }
    | undefined;
  return row?.receivable_id ?? null;
}

export function rememberPayment(paymentRef: string, receivableId: string) {
  openDb()
    .prepare("INSERT INTO payments (payment_ref, receivable_id) VALUES (?, ?)")
    .run(paymentRef, receivableId);
}

export function insertOperation(input: {
  receivableId: string | null;
  kind: string;
  txHash: string;
  expertUrl: string;
  status: string;
}) {
  openDb()
    .prepare(
      `INSERT INTO operations (receivable_id, kind, tx_hash, stellar_expert_url, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .run(
      input.receivableId,
      input.kind,
      input.txHash,
      input.expertUrl,
      input.status,
      new Date().toISOString(),
    );
}

export function operationsFor(receivableId: string): ChainOp[] {
  return openDb()
    .prepare(
      `SELECT kind, tx_hash, stellar_expert_url, status FROM operations
       WHERE receivable_id = ? ORDER BY id ASC`,
    )
    .all(receivableId) as ChainOp[];
}

export type StoredAgentSpend = {
  spend_hash: string;
  payee_hash: string;
  amount_cents: number;
  recorded_at: string;
  tx_hash: string | null;
  stellar_expert_url: string | null;
};

export function getAgentSpend(spendHash: string): StoredAgentSpend | null {
  const row = openDb().prepare("SELECT * FROM agent_spends WHERE spend_hash = ?").get(spendHash) as
    | StoredAgentSpend
    | undefined;
  return row ?? null;
}

export function insertAgentSpend(input: {
  spendHash: string;
  payeeHash: string;
  amountCents: number;
  txHash: string | null;
  expertUrl: string | null;
}) {
  openDb()
    .prepare(
      `INSERT INTO agent_spends (spend_hash, payee_hash, amount_cents, recorded_at, tx_hash, stellar_expert_url)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .run(
      input.spendHash,
      input.payeeHash,
      input.amountCents,
      new Date().toISOString(),
      input.txHash,
      input.expertUrl,
    );
}

export function updateAgentSpendTx(input: {
  spendHash: string;
  txHash: string | null;
  expertUrl: string | null;
}) {
  openDb()
    .prepare(
      `UPDATE agent_spends SET tx_hash = ?, stellar_expert_url = ? WHERE spend_hash = ?`,
    )
    .run(input.txHash, input.expertUrl, input.spendHash);
}
