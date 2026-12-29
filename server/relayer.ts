/**
 * Relayer de Testnet: firma, envía y confirma cada llamada al contrato.
 * Las escrituras se serializan para no pisar el número de secuencia.
 * Si un envío queda sin confirmación, se consulta el hash antes de reintentar.
 */
import { contract, Keypair, Networks, rpc } from "@stellar/stellar-sdk";
import { insertOperation } from "./db.js";

export type RelayerResult = {
  hash: string;
  stellar_expert_url: string;
  result: unknown;
};

const TESTNET_RPC = "https://soroban-testnet.stellar.org";

let queue: Promise<unknown> = Promise.resolve();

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
  const run = queue.then(work, work);
  queue = run.then(
    () => undefined,
    () => undefined,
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

async function confirmHash(server: rpc.Server, hash: string): Promise<rpc.Api.GetTransactionResponse> {
  for (let i = 0; i < 30; i++) {
    const current = await server.getTransaction(hash);
    if (current.status === "SUCCESS" || current.status === "FAILED") return current;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  return server.getTransaction(hash);
}

async function invokeOnce(method: string, args: Record<string, unknown>): Promise<RelayerResult> {
  const secret = process.env.STELLAR_RELAYER_SECRET?.trim() || "";
  const contractId = process.env.STELLAR_CONTRACT_ID?.trim() || "";
  if (!chainConfigured()) throw new Error("relayer_not_configured");

  const keypair = Keypair.fromSecret(secret);
  const passphrase = networkPassphrase();
  const server = new rpc.Server(rpcUrl());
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
    const pendingHash =
      err && typeof err === "object" && "txHash" in err
        ? String((err as { txHash?: unknown }).txHash || "")
        : "";
    if (pendingHash) {
      const confirmed = await confirmHash(server, pendingHash);
      if (confirmed.status === "SUCCESS") {
        return {
          hash: pendingHash,
          stellar_expert_url: expertTxUrl(pendingHash),
          result: confirmed.returnValue ?? null,
        };
      }
    }
    throw err;
  }

  const hash = sent.sendTransactionResponse?.hash;
  if (!hash) throw new Error("relayer_missing_hash");
  const status = sent.getTransactionResponse?.status;
  if (status !== "SUCCESS") {
    const confirmed = await confirmHash(server, hash);
    if (confirmed.status !== "SUCCESS") throw new Error(`relayer_${confirmed.status.toLowerCase()}`);
  }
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
