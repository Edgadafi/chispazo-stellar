/**
 * Crea la identidad del relayer, la fondea con Friendbot y despliega el contrato
 * en Stellar Testnet. No imprime secretos.
 */
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Keypair } from "@stellar/stellar-sdk";

const IDENTITY = "chispa-relayer";

function run(command: string, args: string[], inherit = true): string {
  const result = spawnSync(command, args, {
    encoding: "utf8",
    stdio: inherit ? "inherit" : ["ignore", "pipe", "pipe"],
  });
  if (result.status !== 0) {
    const detail = inherit ? "" : `${result.stderr || result.stdout || ""}`.trim();
    throw new Error(`${command} ${args.join(" ")} failed${detail ? `: ${detail}` : ""}`);
  }
  return (result.stdout || "").trim();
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

async function fund(address: string) {
  const url = `https://friendbot.stellar.org?addr=${encodeURIComponent(address)}`;
  const res = await fetch(url);
  if (res.ok) return;
  const body = await res.text();
  if (res.status === 400 && /already funded|createAccountAlreadyExist/i.test(body)) return;
  throw new Error(`friendbot_failed_${res.status}`);
}

async function main() {
  run("stellar", ["--version"]);
  const listed = spawnSync("stellar", ["keys", "ls"], { encoding: "utf8" });
  const names = (listed.stdout || "").split(/\s+/).filter(Boolean);
  if (!names.includes(IDENTITY)) {
    run("stellar", ["keys", "generate", IDENTITY, "--network", "testnet"]);
  }
  const publicKey = run("stellar", ["keys", "public-key", IDENTITY], false);
  await fund(publicKey);
  run("stellar", ["keys", "fund", IDENTITY, "--network", "testnet"]);

  run("stellar", ["contract", "build"]);
  const wasm = "target/wasm32v1-none/release/chispazo_stellar.wasm";
  if (!existsSync(wasm)) throw new Error(`missing_wasm:${wasm}`);

  const deployed = spawnSync(
    "stellar",
    [
      "contract",
      "deploy",
      "--wasm",
      wasm,
      "--source-account",
      IDENTITY,
      "--network",
      "testnet",
      "--",
      "--relayer",
      publicKey,
    ],
    { encoding: "utf8" },
  );
  if (deployed.status !== 0) {
    throw new Error(`deploy_failed: ${(deployed.stderr || deployed.stdout || "").trim()}`);
  }
  const contractId = (deployed.stdout || "")
    .split(/\s+/)
    .map((part) => part.trim())
    .find((part) => /^C[A-Z0-9]{55}$/.test(part));
  if (!contractId) throw new Error(`deploy_missing_contract_id: ${(deployed.stdout || "").trim()}`);

  const secret = run("stellar", ["keys", "secret", IDENTITY], false);
  Keypair.fromSecret(secret);

  upsertEnv({
    STELLAR_NETWORK: "testnet",
    STELLAR_RPC_URL: "https://soroban-testnet.stellar.org",
    STELLAR_CONTRACT_ID: contractId,
    STELLAR_RELAYER_SECRET: secret,
  });

  console.log(`Identidad pública del relayer: ${publicKey}`);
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
