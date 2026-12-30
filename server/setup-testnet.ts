/**
 * Crea las identidades de Testnet, las fondea y despliega el contrato.
 * No imprime secretos.
 */
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Keypair } from "@stellar/stellar-sdk";

export const RELAYER_IDENTITY = "chispa-relayer";
export const AGENT_IDENTITIES = ["treasury", "chispa", "supplier-test"] as const;

export function cliBin(): string {
  return process.env.STELLAR_CLI_BIN?.trim() || "stellar";
}

export function runCli(args: string[], inherit = false): string {
  const result = spawnSync(cliBin(), args, {
    encoding: "utf8",
    shell: false,
    stdio: inherit ? "inherit" : ["ignore", "pipe", "pipe"],
  });
  if (result.status !== 0) {
    const detail = inherit ? "" : `${result.stderr || result.stdout || ""}`.trim();
    throw new Error(`stellar ${args.join(" ")} failed${detail ? `: ${detail}` : ""}`);
  }
  return (result.stdout || "").trim();
}

export function requireCli301() {
  const version = spawnSync(cliBin(), ["--version"], {
    encoding: "utf8",
    shell: false,
  });
  if (!/\bstellar 30\.1\.\d+\b/.test(`${version.stdout}\n${version.stderr}`)) {
    throw new Error("cli_version_required");
  }
}

export function listedIdentities(): Set<string> {
  const listed = spawnSync(cliBin(), ["keys", "ls"], {
    encoding: "utf8",
    shell: false,
  });
  return new Set((listed.stdout || "").split(/\s+/).filter(Boolean));
}

export async function fundAddress(address: string) {
  const url = `https://friendbot.stellar.org?addr=${encodeURIComponent(address)}`;
  let lastStatus = 0;
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await fetch(url);
    lastStatus = res.status;
    if (res.ok) return;
    const body = await res.text();
    if (res.status === 400 && /already funded|createAccountAlreadyExist/i.test(body)) return;
    if (attempt < 3) await new Promise((resolve) => setTimeout(resolve, 1000 * 2 ** attempt));
  }
  throw new Error(`friendbot_failed_${lastStatus}`);
}

export async function ensureFundedIdentity(name: string): Promise<string> {
  if (!listedIdentities().has(name)) {
    runCli(["keys", "generate", name, "--network", "testnet"]);
  }
  const publicKey = runCli(["keys", "public-key", name]);
  await fundAddress(publicKey);
  runCli(["keys", "fund", name, "--network", "testnet"]);
  return publicKey;
}

export function upsertEnv(values: Record<string, string>, path = ".env") {
  const current = existsSync(path) ? readFileSync(path, "utf8") : "";
  const lines = current ? current.split(/\r?\n/) : [];
  const seen = new Set<string>();
  const next = lines.map((line) => {
    const match = line.match(/^([A-Z0-9_]+)=/);
    if (!match) return line;
    const key = match[1]!;
    if (!(key in values)) return line;
    seen.add(key);
    return `${key}=${values[key]}`;
  });
  for (const [key, value] of Object.entries(values)) {
    if (!seen.has(key)) next.push(`${key}=${value}`);
  }
  writeFileSync(path, next.filter((line, i, arr) => !(line === "" && i === arr.length - 1)).join("\n") + "\n", {
    mode: 0o600,
  });
  chmodSync(path, 0o600);
}

export function readEnvValue(key: string, path = ".env"): string {
  if (!existsSync(path)) return "";
  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (match?.[1] === key) return match[2]!.trim();
  }
  return "";
}

async function main() {
  requireCli301();

  const relayer = await ensureFundedIdentity(RELAYER_IDENTITY);
  console.log(`Identidad pública del relayer: ${relayer}`);

  const agentAddresses: Record<string, string> = {};
  for (const name of AGENT_IDENTITIES) {
    const address = await ensureFundedIdentity(name);
    agentAddresses[name] = address;
    console.log(`Identidad pública ${name}: ${address}`);
  }

  runCli(["contract", "build"], true);
  const wasm = "target/wasm32v1-none/release/chispazo_stellar.wasm";
  if (!existsSync(wasm)) throw new Error(`missing_wasm:${wasm}`);

  const deployed = spawnSync(
    cliBin(),
    [
      "contract",
      "deploy",
      "--wasm",
      wasm,
      "--source-account",
      RELAYER_IDENTITY,
      "--network",
      "testnet",
      "--",
      "--relayer",
      relayer,
    ],
    { encoding: "utf8", shell: false },
  );
  if (deployed.status !== 0) {
    throw new Error(`deploy_failed: ${(deployed.stderr || deployed.stdout || "").trim()}`);
  }
  const contractId = `${deployed.stdout || ""}\n${deployed.stderr || ""}`
    .split(/\s+/)
    .map((part) => part.trim())
    .find((part) => /^C[A-Z0-9]{55}$/.test(part));
  if (!contractId) throw new Error(`deploy_missing_contract_id: ${(deployed.stdout || "").trim()}`);

  const secret = runCli(["keys", "secret", RELAYER_IDENTITY]);
  Keypair.fromSecret(secret);

  const supplier = agentAddresses["supplier-test"]!;
  upsertEnv({
    STELLAR_NETWORK: "testnet",
    STELLAR_RPC_URL: "https://soroban-testnet.stellar.org",
    STELLAR_CONTRACT_ID: contractId,
    STELLAR_RELAYER_SECRET: secret,
    CHISPAZO_TREASURY_IDENTITY: "treasury",
    CHISPAZO_AGENT_IDENTITY: "chispa",
    CHISPAZO_SUPPLIER_IDENTITY: "supplier-test",
    CHISPAZO_SUPPLIER_ALLOWLIST: `supplier-test:${supplier}`,
    CHISPAZO_AGENT_TOKEN: readEnvValue("CHISPAZO_AGENT_TOKEN") || "native",
  });

  console.log(`Contract ID: ${contractId}`);
  console.log(`Stellar Expert: https://stellar.expert/explorer/testnet/contract/${contractId}`);
  console.log("El secreto del relayer quedó en .env y no se imprime.");
}

const entry = process.argv[1] ? resolve(process.argv[1]) : "";
if (entry === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
