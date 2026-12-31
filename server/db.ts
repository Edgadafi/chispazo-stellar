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
  const fromEnv = process.env.CHISPAZO_DB_PATH?.trim();
  if (fromEnv) return fromEnv;
  if (process.env.VERCEL) return "/tmp/chispazo-demo.sqlite";
  return "data/chispazo.sqlite";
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
  db.exec("PRAGMA journal_mode = DELETE;");
  db.exec(`
    CREATE TABLE IF NOT EXISTS meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS rate_windows (
      key TEXT PRIMARY KEY,
      count INTEGER NOT NULL,
      reset_at INTEGER NOT NULL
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
    CREATE TABLE IF NOT EXISTS agent_payments (
      id TEXT PRIMARY KEY,
      spend_ref TEXT NOT NULL UNIQUE,
      supplier_id TEXT NOT NULL,
      supplier_address TEXT NOT NULL,
      amount_cents INTEGER NOT NULL,
      amount_units TEXT NOT NULL,
      decimals INTEGER NOT NULL,
      quote_source TEXT NOT NULL,
      reference_per_mxn TEXT NOT NULL,
      reason TEXT NOT NULL,
      status TEXT NOT NULL,
      unsigned_xdr TEXT,
      payment_tx_hash TEXT,
      spend_hash TEXT,
      payee_hash TEXT,
      record_tx_hash TEXT,
      stellar_expert_url TEXT,
      created_at TEXT NOT NULL,
      paid_at TEXT
    );
    CREATE TABLE IF NOT EXISTS customer_sessions (
      id TEXT PRIMARY KEY,
      channel TEXT NOT NULL,
      peer_id TEXT NOT NULL,
      state_json TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      client_key TEXT,
      UNIQUE(channel, peer_id)
    );
    CREATE TABLE IF NOT EXISTS customer_orders (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      receivable_id TEXT NOT NULL UNIQUE,
      pay_token_hash TEXT NOT NULL,
      items_json TEXT NOT NULL,
      total_cents INTEGER NOT NULL,
      status TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      paid_at TEXT,
      notified_at TEXT
    );
    CREATE TABLE IF NOT EXISTS inbound_messages (
      message_id TEXT PRIMARY KEY,
      channel TEXT NOT NULL,
      received_at TEXT NOT NULL,
      session_id TEXT,
      client_key TEXT
    );
    CREATE TABLE IF NOT EXISTS channel_outbox (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS receipt_payloads (
      receivable_id TEXT PRIMARY KEY,
      payload TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS invoices (
      receivable_id TEXT PRIMARY KEY,
      status TEXT NOT NULL,
      mode TEXT NOT NULL,
      xml TEXT,
      uuid TEXT,
      pac_id TEXT,
      created_at TEXT NOT NULL,
      issued_at TEXT
    );
    CREATE TABLE IF NOT EXISTS merchant_sessions (
      id TEXT PRIMARY KEY,
      channel TEXT NOT NULL,
      peer_id TEXT NOT NULL,
      state_json TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(channel, peer_id)
    );
  `);
  ensurePublicColumns(db);
  return db;
}

function columnNames(conn: DatabaseSync, table: string): Set<string> {
  const cols = conn.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  return new Set(cols.map((col) => col.name));
}

function ensurePublicColumns(conn: DatabaseSync) {
  const inbound = columnNames(conn, "inbound_messages");
  if (!inbound.has("session_id")) conn.exec("ALTER TABLE inbound_messages ADD COLUMN session_id TEXT");
  if (!inbound.has("client_key")) conn.exec("ALTER TABLE inbound_messages ADD COLUMN client_key TEXT");
  const sessions = columnNames(conn, "customer_sessions");
  if (!sessions.has("client_key")) conn.exec("ALTER TABLE customer_sessions ADD COLUMN client_key TEXT");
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

export function listAgentSpends(): StoredAgentSpend[] {
  return openDb()
    .prepare(
      `SELECT spend_hash, payee_hash, amount_cents, recorded_at, tx_hash, stellar_expert_url
       FROM agent_spends ORDER BY recorded_at ASC`,
    )
    .all() as StoredAgentSpend[];
}

export function countSettledSales(): number {
  const row = openDb()
    .prepare(
      `SELECT COUNT(*) AS n FROM receivables WHERE status IN ('settled', 'allocated')`,
    )
    .get() as { n: number };
  return Number(row.n);
}

export type AgentPaymentStatus =
  | "proposed"
  | "awaiting_approval"
  | "submitted"
  | "paid"
  | "failed";

export type StoredAgentPayment = {
  id: string;
  spend_ref: string;
  supplier_id: string;
  supplier_address: string;
  amount_cents: number;
  amount_units: string;
  decimals: number;
  quote_source: string;
  reference_per_mxn: string;
  reason: string;
  status: AgentPaymentStatus;
  unsigned_xdr: string | null;
  payment_tx_hash: string | null;
  spend_hash: string | null;
  payee_hash: string | null;
  record_tx_hash: string | null;
  stellar_expert_url: string | null;
  created_at: string;
  paid_at: string | null;
};

export function insertAgentPayment(row: StoredAgentPayment) {
  openDb()
    .prepare(
      `INSERT INTO agent_payments (
        id, spend_ref, supplier_id, supplier_address, amount_cents, amount_units, decimals,
        quote_source, reference_per_mxn, reason, status, unsigned_xdr, payment_tx_hash,
        spend_hash, payee_hash, record_tx_hash, stellar_expert_url, created_at, paid_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      row.id,
      row.spend_ref,
      row.supplier_id,
      row.supplier_address,
      row.amount_cents,
      row.amount_units,
      row.decimals,
      row.quote_source,
      row.reference_per_mxn,
      row.reason,
      row.status,
      row.unsigned_xdr,
      row.payment_tx_hash,
      row.spend_hash,
      row.payee_hash,
      row.record_tx_hash,
      row.stellar_expert_url,
      row.created_at,
      row.paid_at,
    );
}

export function getAgentPayment(id: string): StoredAgentPayment | null {
  const row = openDb().prepare("SELECT * FROM agent_payments WHERE id = ?").get(id) as
    | StoredAgentPayment
    | undefined;
  return row ?? null;
}

export function claimAgentPayment(
  id: string,
  fromStatus: StoredAgentPayment["status"],
  toStatus: StoredAgentPayment["status"],
): boolean {
  const result = openDb()
    .prepare("UPDATE agent_payments SET status = ? WHERE id = ? AND status = ?")
    .run(toStatus, id, fromStatus);
  return Number(result.changes) === 1;
}

export function updateAgentPayment(row: StoredAgentPayment) {
  openDb()
    .prepare(
      `UPDATE agent_payments SET
        status = ?, unsigned_xdr = ?, payment_tx_hash = ?, spend_hash = ?, payee_hash = ?,
        record_tx_hash = ?, stellar_expert_url = ?, paid_at = ?
       WHERE id = ?`,
    )
    .run(
      row.status,
      row.unsigned_xdr,
      row.payment_tx_hash,
      row.spend_hash,
      row.payee_hash,
      row.record_tx_hash,
      row.stellar_expert_url,
      row.paid_at,
      row.id,
    );
}

export function listAgentPayments(): StoredAgentPayment[] {
  return openDb()
    .prepare("SELECT * FROM agent_payments ORDER BY created_at ASC")
    .all() as StoredAgentPayment[];
}

export function latestOpenProposal(): StoredAgentPayment | null {
  const row = openDb()
    .prepare(
      `SELECT * FROM agent_payments
       WHERE status IN ('proposed', 'awaiting_approval', 'submitted')
       ORDER BY created_at DESC LIMIT 1`,
    )
    .get() as StoredAgentPayment | undefined;
  return row ?? null;
}

export type CustomerSession = {
  id: string;
  channel: string;
  peer_id: string;
  state_json: string;
  updated_at: string;
  client_key: string | null;
};

export type CustomerOrder = {
  id: string;
  session_id: string;
  receivable_id: string;
  pay_token_hash: string;
  items_json: string;
  total_cents: number;
  status: "open" | "paid" | "expired";
  expires_at: string;
  created_at: string;
  paid_at: string | null;
  notified_at: string | null;
};

export function getCustomerSession(channel: string, peerId: string): CustomerSession | null {
  const row = openDb()
    .prepare("SELECT * FROM customer_sessions WHERE channel = ? AND peer_id = ?")
    .get(channel, peerId) as CustomerSession | undefined;
  return row ?? null;
}

export function getCustomerSessionById(id: string): CustomerSession | null {
  const row = openDb().prepare("SELECT * FROM customer_sessions WHERE id = ?").get(id) as
    | CustomerSession
    | undefined;
  return row ?? null;
}

export function upsertCustomerSession(row: CustomerSession) {
  openDb()
    .prepare(
      `INSERT INTO customer_sessions (id, channel, peer_id, state_json, updated_at, client_key)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(channel, peer_id) DO UPDATE SET
         state_json = excluded.state_json,
         updated_at = excluded.updated_at,
         client_key = COALESCE(customer_sessions.client_key, excluded.client_key)`,
    )
    .run(row.id, row.channel, row.peer_id, row.state_json, row.updated_at, row.client_key);
}

export function insertCustomerOrder(row: CustomerOrder) {
  openDb()
    .prepare(
      `INSERT INTO customer_orders (
        id, session_id, receivable_id, pay_token_hash, items_json, total_cents,
        status, expires_at, created_at, paid_at, notified_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      row.id,
      row.session_id,
      row.receivable_id,
      row.pay_token_hash,
      row.items_json,
      row.total_cents,
      row.status,
      row.expires_at,
      row.created_at,
      row.paid_at,
      row.notified_at,
    );
}

export function getCustomerOrder(id: string): CustomerOrder | null {
  const row = openDb().prepare("SELECT * FROM customer_orders WHERE id = ?").get(id) as
    | CustomerOrder
    | undefined;
  return row ?? null;
}

export function getCustomerOrderByReceivable(receivableId: string): CustomerOrder | null {
  const row = openDb()
    .prepare("SELECT * FROM customer_orders WHERE receivable_id = ?")
    .get(receivableId) as CustomerOrder | undefined;
  return row ?? null;
}

export function updateCustomerOrder(row: CustomerOrder) {
  openDb()
    .prepare(
      `UPDATE customer_orders SET status = ?, paid_at = ?, notified_at = ? WHERE id = ?`,
    )
    .run(row.status, row.paid_at, row.notified_at, row.id);
}

export function inboundMessageSeen(messageId: string): boolean {
  const row = openDb().prepare("SELECT message_id FROM inbound_messages WHERE message_id = ?").get(messageId) as
    | { message_id: string }
    | undefined;
  return Boolean(row);
}

export function rememberInboundMessage(
  messageId: string,
  channel: string,
  sessionId: string,
  clientKey: string | null,
): boolean {
  const result = openDb()
    .prepare(
      `INSERT OR IGNORE INTO inbound_messages (message_id, channel, received_at, session_id, client_key)
       VALUES (?, ?, ?, ?, ?)`,
    )
    .run(messageId, channel, new Date().toISOString(), sessionId, clientKey);
  return Number(result.changes) > 0;
}

export function insertOutbox(sessionId: string, payloadJson: string) {
  openDb()
    .prepare(
      `INSERT INTO channel_outbox (session_id, payload_json, created_at) VALUES (?, ?, ?)`,
    )
    .run(sessionId, payloadJson, new Date().toISOString());
}

export function listOutbox(sessionId: string, afterId: number): Array<{ id: number; payload_json: string }> {
  return openDb()
    .prepare(
      `SELECT id, payload_json FROM channel_outbox WHERE session_id = ? AND id > ? ORDER BY id ASC`,
    )
    .all(sessionId, afterId) as Array<{ id: number; payload_json: string }>;
}

export function prunePublicCustomerData(cutoffIso: string, nowIso = new Date().toISOString()) {
  const db = openDb();
  db.prepare(
    `UPDATE customer_orders SET status = 'expired' WHERE status = 'open' AND expires_at <= ?`,
  ).run(nowIso);
  db.prepare("DELETE FROM inbound_messages WHERE received_at < ?").run(cutoffIso);
  db.prepare("DELETE FROM channel_outbox WHERE created_at < ?").run(cutoffIso);
  db.prepare(
    `DELETE FROM customer_sessions
     WHERE updated_at < ?
       AND id NOT IN (
         SELECT session_id FROM customer_orders
         WHERE status = 'open' AND expires_at > ?
       )`,
  ).run(cutoffIso, nowIso);
}

export function countCustomerSessions(): number {
  const row = openDb().prepare("SELECT COUNT(*) AS n FROM customer_sessions").get() as { n: number };
  return Number(row.n);
}

export function countCustomerSessionsForClient(clientKey: string): number {
  const row = openDb()
    .prepare("SELECT COUNT(*) AS n FROM customer_sessions WHERE client_key = ?")
    .get(clientKey) as { n: number };
  return Number(row.n);
}

export function countInboundMessages(): number {
  const row = openDb().prepare("SELECT COUNT(*) AS n FROM inbound_messages").get() as { n: number };
  return Number(row.n);
}

export function countInboundForSession(sessionId: string): number {
  const row = openDb()
    .prepare("SELECT COUNT(*) AS n FROM inbound_messages WHERE session_id = ?")
    .get(sessionId) as { n: number };
  return Number(row.n);
}

export function countInboundForClient(clientKey: string): number {
  const row = openDb()
    .prepare("SELECT COUNT(*) AS n FROM inbound_messages WHERE client_key = ?")
    .get(clientKey) as { n: number };
  return Number(row.n);
}

export function countOutbox(sessionId: string): number {
  const row = openDb()
    .prepare("SELECT COUNT(*) AS n FROM channel_outbox WHERE session_id = ?")
    .get(sessionId) as { n: number };
  return Number(row.n);
}

export function getOpenOrderForSession(sessionId: string): CustomerOrder | null {
  const row = openDb()
    .prepare(
      `SELECT * FROM customer_orders WHERE session_id = ? AND status = 'open' ORDER BY created_at DESC LIMIT 1`,
    )
    .get(sessionId) as CustomerOrder | undefined;
  return row ?? null;
}

export function saveReceiptPayload(receivableId: string, payload: string) {
  openDb()
    .prepare(
      `INSERT INTO receipt_payloads (receivable_id, payload, created_at) VALUES (?, ?, ?)
       ON CONFLICT(receivable_id) DO NOTHING`,
    )
    .run(receivableId, payload, new Date().toISOString());
}

export function getReceiptPayload(receivableId: string): string | null {
  const row = openDb()
    .prepare("SELECT payload FROM receipt_payloads WHERE receivable_id = ?")
    .get(receivableId) as { payload: string } | undefined;
  return row?.payload ?? null;
}

export function listReceivableRows(): StoredReceivable[] {
  return openDb()
    .prepare("SELECT * FROM receivables ORDER BY issued_at ASC")
    .all() as StoredReceivable[];
}

export type StoredInvoice = {
  receivable_id: string;
  status: "pending_confirm" | "issued";
  mode: string;
  xml: string | null;
  uuid: string | null;
  pac_id: string | null;
  created_at: string;
  issued_at: string | null;
};

export function getInvoice(receivableId: string): StoredInvoice | null {
  const row = openDb().prepare("SELECT * FROM invoices WHERE receivable_id = ?").get(receivableId) as
    | StoredInvoice
    | undefined;
  return row ?? null;
}

export function upsertInvoice(row: StoredInvoice) {
  openDb()
    .prepare(
      `INSERT INTO invoices (receivable_id, status, mode, xml, uuid, pac_id, created_at, issued_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(receivable_id) DO UPDATE SET
         status = excluded.status,
         mode = excluded.mode,
         xml = excluded.xml,
         uuid = excluded.uuid,
         pac_id = excluded.pac_id,
         issued_at = excluded.issued_at
       WHERE invoices.status != 'issued'`,
    )
    .run(
      row.receivable_id,
      row.status,
      row.mode,
      row.xml,
      row.uuid,
      row.pac_id,
      row.created_at,
      row.issued_at,
    );
}

export function claimInvoiceIssue(receivableId: string): boolean {
  const result = openDb()
    .prepare(
      `UPDATE invoices SET status = 'issued', issued_at = ?
       WHERE receivable_id = ? AND status = 'pending_confirm'`,
    )
    .run(new Date().toISOString(), receivableId);
  return Number(result.changes) === 1;
}

export function saveInvoicePacId(receivableId: string, pacId: string, uuid: string) {
  openDb()
    .prepare(
      `UPDATE invoices SET pac_id = ?, uuid = ?
       WHERE receivable_id = ? AND status = 'issued'`,
    )
    .run(pacId, uuid, receivableId);
}

export function completeIssuedInvoice(input: {
  receivableId: string;
  xml: string;
  uuid: string;
  pacId: string | null;
  mode: string;
}) {
  openDb()
    .prepare(
      `UPDATE invoices SET xml = ?, uuid = ?, pac_id = ?, mode = ?
       WHERE receivable_id = ? AND status = 'issued'`,
    )
    .run(input.xml, input.uuid, input.pacId, input.mode, input.receivableId);
}

export function releaseInvoiceClaim(receivableId: string): boolean {
  const result = openDb()
    .prepare(
      `UPDATE invoices SET status = 'pending_confirm', issued_at = NULL
       WHERE receivable_id = ? AND status = 'issued' AND xml IS NULL AND pac_id IS NULL`,
    )
    .run(receivableId);
  return Number(result.changes) === 1;
}

export type MerchantSession = {
  id: string;
  channel: string;
  peer_id: string;
  state_json: string;
  updated_at: string;
};

export function getMerchantSession(channel: string, peerId: string): MerchantSession | null {
  const row = openDb()
    .prepare("SELECT * FROM merchant_sessions WHERE channel = ? AND peer_id = ?")
    .get(channel, peerId) as MerchantSession | undefined;
  return row ?? null;
}

export function getMerchantSessionById(id: string): MerchantSession | null {
  const row = openDb().prepare("SELECT * FROM merchant_sessions WHERE id = ?").get(id) as
    | MerchantSession
    | undefined;
  return row ?? null;
}

export function upsertMerchantSession(row: MerchantSession) {
  openDb()
    .prepare(
      `INSERT INTO merchant_sessions (id, channel, peer_id, state_json, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(channel, peer_id) DO UPDATE SET
         state_json = excluded.state_json,
         updated_at = excluded.updated_at`,
    )
    .run(row.id, row.channel, row.peer_id, row.state_json, row.updated_at);
}
