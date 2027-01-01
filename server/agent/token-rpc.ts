/**
 * Lecturas de token y ledger por Stellar RPC.
 * Proponer reabasto en Vercel no puede depender del binario stellar.
 */
import * as StellarSdk from "@stellar/stellar-sdk";

const TESTNET_RPC = "https://soroban-testnet.stellar.org";
const ACCOUNT_RE = /^G[A-Z0-9]{55}$/;
const CONTRACT_RE = /^C[A-Z0-9]{55}$/;
const TOKEN_RE = /^(native|C[A-Z0-9]{55}|[A-Z0-9]{1,12}:G[A-Z0-9]{55})$/;
const UNITS_RE = /^[0-9]+$/;

export type TokenReader = {
  decimals(tokenId: string): Promise<number>;
  balance(tokenId: string, account: string): Promise<string>;
  allowance(tokenId: string, from: string, spender: string): Promise<string>;
  latestLedger(): Promise<number>;
};

let reader: TokenReader | null = null;

export function setTokenReader(next: TokenReader | null) {
  reader = next;
}

function rpcUrl(): string {
  return process.env.STELLAR_RPC_URL?.trim() || TESTNET_RPC;
}

function networkPassphrase(): string {
  const network = (process.env.STELLAR_NETWORK || "testnet").trim();
  if (network !== "testnet") throw new Error("relayer_testnet_only");
  return StellarSdk.Networks.TESTNET;
}

function server() {
  return new StellarSdk.rpc.Server(rpcUrl());
}

export function tokenContractId(tokenId: string): string {
  if (!TOKEN_RE.test(tokenId)) throw new Error("cli_arg_invalid");
  const passphrase = networkPassphrase();
  if (tokenId === "native") return StellarSdk.Asset.native().contractId(passphrase);
  if (CONTRACT_RE.test(tokenId)) return tokenId;
  const [code, issuer] = tokenId.split(":");
  if (!code || !issuer) throw new Error("cli_arg_invalid");
  return new StellarSdk.Asset(code, issuer).contractId(passphrase);
}

function units(value: unknown, invalid: string): string {
  const text = typeof value === "bigint" ? value.toString() : String(value ?? "").trim();
  if (!UNITS_RE.test(text)) throw new Error(invalid);
  return text;
}

async function query<T>(tokenId: string, method: string, args?: Record<string, unknown> | null): Promise<T> {
  const { result } = await server().queryContract<T>(
    tokenContractId(tokenId),
    method,
    args ?? null,
    networkPassphrase(),
  );
  return result;
}

export async function rpcDecimals(tokenId: string): Promise<number> {
  if (reader) return reader.decimals(tokenId);
  const decimals = Number(await query<number>(tokenId, "decimals"));
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 18) throw new Error("decimals_invalid");
  return decimals;
}

export async function rpcBalance(tokenId: string, account: string): Promise<string> {
  if (!ACCOUNT_RE.test(account)) throw new Error("cli_arg_invalid");
  if (reader) return reader.balance(tokenId, account);
  return units(await query<bigint>(tokenId, "balance", { id: account }), "balance_invalid");
}

export async function rpcAllowance(tokenId: string, from: string, spender: string): Promise<string> {
  if (!ACCOUNT_RE.test(from) || !ACCOUNT_RE.test(spender)) throw new Error("cli_arg_invalid");
  if (reader) return reader.allowance(tokenId, from, spender);
  return units(await query<bigint>(tokenId, "allowance", { from, spender }), "allowance_invalid");
}

export async function rpcLatestLedger(): Promise<number> {
  if (reader) return reader.latestLedger();
  const ledger = await server().getLatestLedger();
  const sequence = Number(ledger.sequence);
  if (!Number.isInteger(sequence) || sequence <= 0) throw new Error("ledger_invalid");
  return sequence;
}
