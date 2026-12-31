/**
 * Relayer de Testnet: firma, envía y confirma cada llamada al contrato.
 * Las escrituras se serializan para no pisar el número de secuencia.
 * Si un envío queda sin confirmación, se consulta el hash antes de reintentar.
 */
import { contract, Keypair, Networks, rpc } from "@stellar/stellar-sdk";

import { deleteMeta, getMeta, insertOperation, setMeta } from "./db.js";

export type RelayerResult = {
  hash: string;
  stellar_expert_url: string;
  result: unknown;
};

const TESTNET_RPC = "https://soroban-testnet.stellar.org";
const PENDING_TX_KEY = "pending_tx_hash";
const HASH_RE = /^[0-9a-f]{64}$/i;

let queue: Promise<unknown> = Promise.resolve();
let queueDepth = 0;

const RELAYER_COUNT_KEY = "public_relayer_inflight";
const RELAYER_AT_KEY = "public_relayer_inflight_at";
const RELAYER_STALE_MS = 90_000;

export function relayerQueueDepth(): number {
  return queueDepth;
}

function publicInFlight(): number {
  const updated = Number(getMeta(RELAYER_AT_KEY) || "0");
  if (!updated || Date.now() - updated > RELAYER_STALE_MS) return 0;
  const count = Number(getMeta(RELAYER_COUNT_KEY) || "0");
  return Number.isInteger(count) && count > 0 ? count : 0;
}

function setPublicInFlight(count: number) {
  setMeta(RELAYER_COUNT_KEY, String(Math.max(0, count)));
  setMeta(RELAYER_AT_KEY, String(Date.now()));
}

export function publicRelayerBusy(max = 2): boolean {
  return publicInFlight() >= max || queueDepth >= max + 2;
}

export function beginPublicRelayerJob(max = 2) {
  if (publicRelayerBusy(max)) throw new Error("relayer_busy");
  setPublicInFlight(publicInFlight() + 1);
}

export function endPublicRelayerJob() {
  setPublicInFlight(publicInFlight() - 1);
}

export function chainConfigured(): boolean {
  const contractId = process.env.STELLAR_CONTRACT_ID?.trim() || "";
  const secret = process.env.STELLAR_RELAYER_SECRET?.trim() || "";
  return /^C[A-Z0-9]{55}$/.test(contractId) && secret.startsWith("S");
}

export function expertTxUrl(hash: string): string {
  return `https://stellar.expert/explorer/testnet/tx/${hash}`;
}

export function expertContractUrl(contractId: string): string {
  return `https://stellar.expert/explorer/testnet/contract/${contractId}`;
}

function enqueue<T>(work: () => Promise<T>): Promise<T> {
  queueDepth += 1;
  const run = queue.then(work, work);
  queue = run.then(
    () => {
      queueDepth = Math.max(0, queueDepth - 1);
    },
    () => {
      queueDepth = Math.max(0, queueDepth - 1);
    },
  );
  return run;
}

function rpcUrl(): string {
  return process.env.STELLAR_RPC_URL?.trim() || TESTNET_RPC;
}

function networkPassphrase(): string {
  const network = (process.env.STELLAR_NETWORK || "testnet").trim();
  if (network !== "testnet") throw new Error("relayer_testnet_only");
  return Networks.TESTNET;
}

export function pendingHashFromError(err: unknown): string {
  if (err && typeof err === "object") {
    const record = err as { txHash?: unknown; hash?: unknown; message?: unknown };
    for (const value of [record.txHash, record.hash]) {
      if (typeof value === "string" && HASH_RE.test(value)) return value.toLowerCase();
    }
  }
  const message = err instanceof Error ? err.message : String(err ?? "");
  const jsonHash = message.match(/"hash"\s*:\s*"([0-9a-f]{64})"/i);
  if (jsonHash?.[1]) return jsonHash[1].toLowerCase();
  const labeled = message.match(/\b(?:txHash|transaction)\s*[:=]\s*([0-9a-f]{64})\b/i);
  return labeled?.[1]?.toLowerCase() || "";
}

async function confirmHash(server: rpc.Server, hash: string): Promise<rpc.Api.GetTransactionResponse> {
  for (let i = 0; i < 30; i++) {
    const current = await server.getTransaction(hash);
    if (current.status === "SUCCESS" || current.status === "FAILED") return current;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  return server.getTransaction(hash);
}

function rememberPending(hash: string) {
  setMeta(PENDING_TX_KEY, hash);
}

function clearPending() {
  deleteMeta(PENDING_TX_KEY);
}

async function settlePending(server: rpc.Server): Promise<void> {
  const pending = getMeta(PENDING_TX_KEY);
  if (!pending || !HASH_RE.test(pending)) return;
  const confirmed = await confirmHash(server, pending);
  if (confirmed.status === "SUCCESS" || confirmed.status === "FAILED") {
    clearPending();
    return;
  }
  throw new Error(`relayer_pending:${pending}`);
}

async function confirmOrThrow(server: rpc.Server, hash: string): Promise<rpc.Api.GetTransactionResponse> {
  const confirmed = await confirmHash(server, hash);
  if (confirmed.status === "SUCCESS") {
    clearPending();
    return confirmed;
  }
  if (confirmed.status === "FAILED") {
    clearPending();
    throw new Error("relayer_failed");
  }
  rememberPending(hash);
  throw new Error(`relayer_pending:${hash}`);
}

async function invokeOnce(method: string, args: Record<string, unknown>): Promise<RelayerResult> {
  const secret = process.env.STELLAR_RELAYER_SECRET?.trim() || "";
  const contractId = process.env.STELLAR_CONTRACT_ID?.trim() || "";
  if (!chainConfigured()) throw new Error("relayer_not_configured");

  const keypair = Keypair.fromSecret(secret);
  const passphrase = networkPassphrase();
  const server = new rpc.Server(rpcUrl());
  await settlePending(server);

  const signer = contract.basicNodeSigner(keypair, passphrase);
  const client = await contract.Client.from({
    contractId,
    rpcUrl: rpcUrl(),
    networkPassphrase: passphrase,
    publicKey: keypair.publicKey(),
    ...signer,
  });

  const assembled = await contract.Client.invoke(client, method, args);
  let sent;
  try {
    sent = await assembled.signAndSend();
  } catch (err) {
    const pendingHash = pendingHashFromError(err);
    if (pendingHash) {
      const confirmed = await confirmOrThrow(server, pendingHash);
      return {
        hash: pendingHash,
        stellar_expert_url: expertTxUrl(pendingHash),
        result: confirmed.status === "SUCCESS" ? confirmed.returnValue ?? null : null,
      };
    }
    throw err;
  }

  const hash = sent.sendTransactionResponse?.hash;
  if (!hash) throw new Error("relayer_missing_hash");
  const status = sent.getTransactionResponse?.status;
  if (status !== "SUCCESS") {
    const confirmed = await confirmOrThrow(server, hash);
    return {
      hash,
      stellar_expert_url: expertTxUrl(hash),
      result: confirmed.status === "SUCCESS" ? confirmed.returnValue ?? sent.result : sent.result,
    };
  }
  clearPending();
  return {
    hash,
    stellar_expert_url: expertTxUrl(hash),
    result: sent.result,
  };
}

export async function submitContractCall(input: {
  method: string;
  args: Record<string, unknown>;
  receivableId: string | null;
}): Promise<RelayerResult> {
  return enqueue(async () => {
    const submitted = await invokeOnce(input.method, input.args);
    insertOperation({
      receivableId: input.receivableId,
      kind: input.method,
      txHash: submitted.hash,
      expertUrl: submitted.stellar_expert_url,
      status: "SUCCESS",
    });
    return submitted;
  });
}

function hashHex(value: unknown): string | null {
  if (!value) return null;
  if (typeof value === "string" && HASH_RE.test(value)) return value.toLowerCase();
  if (Buffer.isBuffer(value)) return value.toString("hex");
  if (value instanceof Uint8Array) return Buffer.from(value).toString("hex");
  return null;
}

export type ChainReceivable = {
  id: string;
  receipt_hash: string | null;
  amount_cents: number;
  status: string;
};

/** Lectura de solo consulta. Usa RPC, no Horizon. */
export async function readReceivableOnChain(id: string): Promise<ChainReceivable | null> {
  if (!chainConfigured()) return null;
  const contractId = process.env.STELLAR_CONTRACT_ID?.trim() || "";
  const server = new rpc.Server(rpcUrl());
  const { result, isReadCall } = await server.queryContract<{
    id?: unknown;
    receipt_hash?: unknown;
    amount_cents?: unknown;
    status?: unknown;
    value?: {
      id?: unknown;
      receipt_hash?: unknown;
      amount_cents?: unknown;
      status?: unknown;
    };
  }>(contractId, "get_receivable", { id }, networkPassphrase());
  if (!isReadCall || !result) return null;
  const row = result.value && typeof result.value === "object" ? result.value : result;
  const status = typeof row.status === "string"
    ? row.status
    : row.status && typeof row.status === "object" && "tag" in row.status
      ? String((row.status as { tag?: unknown }).tag || "")
      : row.status && typeof row.status === "object"
        ? String(Object.keys(row.status as object)[0] || "")
        : "";
  return {
    id: String(row.id || id),
    receipt_hash: hashHex(row.receipt_hash),
    amount_cents: Number(row.amount_cents || 0),
    status,
  };
}
