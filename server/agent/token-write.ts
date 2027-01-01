/**
 * Escrituras SAC por Stellar SDK y RPC.
 * Allowance, transfer-from y el pago grande no pueden depender del binario stellar en Vercel.
 */
import { contract, Networks, rpc } from "@stellar/stellar-sdk";
import { agentKeypair, sdkWritesConfigured, treasuryKeypair } from "./accounts.js";
import { tokenContractId } from "./token-rpc.js";

const TESTNET_RPC = "https://soroban-testnet.stellar.org";
const ACCOUNT_RE = /^G[A-Z0-9]{55}$/;
const UNITS_RE = /^[0-9]+$/;
const HASH_RE = /^[0-9a-f]{64}$/i;

export type WriteResult = {
  hash: string;
  timedOut: boolean;
};

export type TokenWriter = {
  approve(input: {
    tokenId: string;
    from: string;
    spender: string;
    amount: string;
    expirationLedger: number;
  }): Promise<WriteResult>;
  transferFrom(input: {
    tokenId: string;
    spender: string;
    from: string;
    to: string;
    amount: string;
  }): Promise<WriteResult>;
  transfer(input: {
    tokenId: string;
    from: string;
    to: string;
    amount: string;
  }): Promise<WriteResult>;
  confirm(hash: string): Promise<"SUCCESS" | "FAILED" | "NOT_FOUND" | "PENDING">;
};

let writer: TokenWriter | null = null;
let queue: Promise<unknown> = Promise.resolve();

export function setTokenWriter(next: TokenWriter | null) {
  writer = next;
}

function rpcUrl(): string {
  return process.env.STELLAR_RPC_URL?.trim() || TESTNET_RPC;
}

function networkPassphrase(): string {
  const network = (process.env.STELLAR_NETWORK || "testnet").trim();
  if (network !== "testnet") throw new Error("relayer_testnet_only");
  return Networks.TESTNET;
}

function server() {
  return new rpc.Server(rpcUrl());
}

function requireAccount(value: string) {
  if (!ACCOUNT_RE.test(value)) throw new Error("cli_arg_invalid");
}

function requireUnits(value: string) {
  if (!UNITS_RE.test(value) || value === "0") throw new Error("cli_arg_invalid");
}

function enqueue<T>(work: () => Promise<T>): Promise<T> {
  const run = queue.then(work, work);
  queue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

function hashFromError(err: unknown): string {
  if (err && typeof err === "object") {
    const record = err as { txHash?: unknown; hash?: unknown };
    for (const value of [record.txHash, record.hash]) {
      if (typeof value === "string" && HASH_RE.test(value)) return value.toLowerCase();
    }
  }
  const message = err instanceof Error ? err.message : String(err ?? "");
  const match = message.match(/\b([0-9a-f]{64})\b/i);
  return match?.[1]?.toLowerCase() || "";
}

async function invokeSac(
  keypair: ReturnType<typeof treasuryKeypair>,
  tokenId: string,
  method: string,
  args: Record<string, unknown>,
): Promise<WriteResult> {
  const passphrase = networkPassphrase();
  const client = await contract.Client.from({
    contractId: tokenContractId(tokenId),
    rpcUrl: rpcUrl(),
    networkPassphrase: passphrase,
    publicKey: keypair.publicKey(),
    ...contract.basicNodeSigner(keypair, passphrase),
  });
  const assembled = await contract.Client.invoke(client, method, args, { timeoutInSeconds: 60 });
  try {
    const sent = await assembled.signAndSend();
    const hash = sent.sendTransactionResponse?.hash || "";
    if (!HASH_RE.test(hash)) throw new Error("payment_hash_missing");
    const status = sent.getTransactionResponse?.status;
    if (status === "SUCCESS") return { hash: hash.toLowerCase(), timedOut: false };
    if (status === "FAILED") throw new Error("payment_failed");
    return { hash: hash.toLowerCase(), timedOut: true };
  } catch (err) {
    const hash = hashFromError(err);
    if (hash) return { hash, timedOut: true };
    const message = err instanceof Error ? err.message : "";
    if (/simulation failed|not enough allowance|insufficient/i.test(message)) {
      throw new Error("simulation failed");
    }
    throw err instanceof Error ? err : new Error("payment_failed");
  }
}

export async function rpcConfirm(hash: string): Promise<"SUCCESS" | "FAILED" | "NOT_FOUND" | "PENDING"> {
  if (!HASH_RE.test(hash)) throw new Error("payment_hash_missing");
  if (writer) return writer.confirm(hash);
  const current = await server().getTransaction(hash);
  if (current.status === "SUCCESS") return "SUCCESS";
  if (current.status === "FAILED") return "FAILED";
  if (current.status === "NOT_FOUND") return "NOT_FOUND";
  return "PENDING";
}

export async function confirmPayment(hash: string): Promise<"SUCCESS" | "FAILED" | "NOT_FOUND"> {
  const attemptsRaw = Number(process.env.CHISPAZO_AGENT_CONFIRM_ATTEMPTS || "");
  const waitRaw = Number(process.env.CHISPAZO_AGENT_CONFIRM_WAIT_MS || "");
  const attempts = Number.isInteger(attemptsRaw) && attemptsRaw > 0 ? attemptsRaw : 8;
  const waitMs = Number.isInteger(waitRaw) && waitRaw >= 0 ? waitRaw : 1000;
  let last: "SUCCESS" | "FAILED" | "NOT_FOUND" | "PENDING" = "PENDING";
  for (let i = 0; i < attempts; i++) {
    last = await rpcConfirm(hash);
    if (last === "SUCCESS" || last === "FAILED") return last;
    if (i < attempts - 1 && waitMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    }
  }
  if (last === "NOT_FOUND") return "NOT_FOUND";
  throw new Error(`payment_pending:${hash}`);
}

export function canWriteWithSdk(): boolean {
  return Boolean(writer) || sdkWritesConfigured();
}

export function requireSdkWrites() {
  if (!canWriteWithSdk()) throw new Error("agent_keys_missing");
}

export async function approveAllowance(input: {
  tokenId: string;
  from: string;
  spender: string;
  amount: string;
  expirationLedger: number;
}): Promise<WriteResult> {
  requireAccount(input.from);
  requireAccount(input.spender);
  requireUnits(input.amount);
  if (!Number.isInteger(input.expirationLedger) || input.expirationLedger <= 0) {
    throw new Error("cli_arg_invalid");
  }
  if (writer) return writer.approve(input);
  if (!sdkWritesConfigured()) throw new Error("agent_keys_missing");
  return enqueue(() => invokeSac(treasuryKeypair(), input.tokenId, "approve", {
    from: input.from,
    spender: input.spender,
    amount: BigInt(input.amount),
    live_until_ledger: input.expirationLedger,
  }));
}

export async function transferFromAllowance(input: {
  tokenId: string;
  spender: string;
  from: string;
  to: string;
  amount: string;
}): Promise<WriteResult> {
  requireAccount(input.spender);
  requireAccount(input.from);
  requireAccount(input.to);
  requireUnits(input.amount);
  if (writer) return writer.transferFrom(input);
  if (!sdkWritesConfigured()) throw new Error("agent_keys_missing");
  return enqueue(() => invokeSac(agentKeypair(), input.tokenId, "transfer_from", {
    spender: input.spender,
    from: input.from,
    to: input.to,
    amount: BigInt(input.amount),
  }));
}

export async function transferFromTreasury(input: {
  tokenId: string;
  from: string;
  to: string;
  amount: string;
}): Promise<WriteResult> {
  requireAccount(input.from);
  requireAccount(input.to);
  requireUnits(input.amount);
  if (writer) return writer.transfer(input);
  if (!sdkWritesConfigured()) throw new Error("agent_keys_missing");
  return enqueue(() => invokeSac(treasuryKeypair(), input.tokenId, "transfer", {
    from: input.from,
    to: input.to,
    amount: BigInt(input.amount),
  }));
}
