/**
 * Crea las identidades de tesorería, ChIspA y el proveedor de prueba.
 * Las fondea en Testnet. No imprime secretos.
 */
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { upsertEnv } from "../setup-testnet.js";
import { agentConfig } from "./policy.js";
import { identityAddress } from "./stellar-cli.js";

const IDENTITIES = ["treasury", "chispa", "supplier-test"] as const;

function run(args: string[]): string {
  const result = spawnSync(process.env.STELLAR_CLI_BIN?.trim() || "stellar", args, {
    encoding: "utf8",
    shell: false,
    stdio: ["ignore", "pipe", "pipe"],
  });
  if (result.status !== 0) {
    throw new Error(`stellar ${args.join(" ")} failed: ${(result.stderr || result.stdout || "").trim()}`);
  }
  return (result.stdout || "").trim();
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
  const version = spawnSync(process.env.STELLAR_CLI_BIN?.trim() || "stellar", ["--version"], {
    encoding: "utf8",
    shell: false,
  });
  if (!/\bstellar 30\.1\.\d+\b/.test(`${version.stdout}\n${version.stderr}`)) {
    throw new Error("cli_version_required");
  }
  const listed = spawnSync(process.env.STELLAR_CLI_BIN?.trim() || "stellar", ["keys", "ls"], {
    encoding: "utf8",
    shell: false,
  });
  const names = new Set((listed.stdout || "").split(/\s+/).filter(Boolean));
  for (const name of IDENTITIES) {
    if (!names.has(name)) {
      run(["keys", "generate", name, "--network", "testnet"]);
    }
    const address = await identityAddress(name);
    await fund(address);
    run(["keys", "fund", name, "--network", "testnet"]);
    console.log(`Identidad pública ${name}: ${address}`);
  }
  const cfg = agentConfig();
  const supplier = await identityAddress("supplier-test");
  upsertEnv({
    CHISPAZO_TREASURY_IDENTITY: cfg.treasuryIdentity,
    CHISPAZO_AGENT_IDENTITY: cfg.agentIdentity,
    CHISPAZO_SUPPLIER_IDENTITY: "supplier-test",
    CHISPAZO_SUPPLIER_ALLOWLIST: `supplier-test:${supplier}`,
    CHISPAZO_AGENT_TOKEN: cfg.tokenId,
  });
  console.log("Las identidades de ChIspA quedaron fondeadas en Testnet. Los secretos no se imprimen.");
}

const entry = process.argv[1] ? resolve(process.argv[1]) : "";
if (entry === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
